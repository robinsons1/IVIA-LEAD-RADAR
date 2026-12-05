const crypto = require('crypto');
const { getDb, runTransaction } = require('../storage/connection');
const { recordAuditLog } = require('../storage/repositories/auditLogsRepo');
const {
  VALID_ROLES,
  USERNAME_REGEX,
  hashPassword,
  verifyPassword,
  formatPublicUser
} = require('../auth/security');

function ensureInitialAdmin() {
  const db = getDb();
  const row = db.prepare('SELECT COUNT(*) AS cnt FROM users').get();
  if ((row?.cnt || 0) > 0) return;

  const username = (process.env.ADMIN_USERNAME || 'robinson').trim();
  const fullName = (process.env.ADMIN_FULL_NAME || 'Robinson Segura').trim();
  const rawPassword = process.env.ADMIN_PASSWORD || 'IngversiaAdmin2026!';

  if (!process.env.ADMIN_PASSWORD) {
    console.warn(
      '[AUTH] ⚠️ ADMIN_PASSWORD no está definido en .env. Usando clave inicial temporal para "robinson"; cámbiala apenas ingreses.'
    );
  }

  const now = new Date().toISOString();
  const id = crypto.randomUUID();
  const passwordHash = hashPassword(rawPassword);

  runTransaction(db, () => {
    db.prepare(`
      INSERT INTO users (
        id, username, full_name, role, password_hash, is_active, created_by, created_at, updated_at
      ) VALUES (?, ?, ?, 'admin', ?, 1, 'sistema', ?, ?)
    `).run(id, username, fullName, passwordHash, now, now);

    recordAuditLog({
      actor: { id, username, fullName },
      action: 'USER_CREATE',
      entityType: 'user',
      entityId: id,
      entityLabel: `${fullName} (@${username})`,
      changes: { role: 'admin', initialSeed: true },
      ipAddress: '127.0.0.1'
    });
  });

  console.log(`[AUTH] Usuario administrador inicial creado: @${username}`);
}

function listUsers() {
  const db = getDb();
  const rows = db.prepare('SELECT * FROM users ORDER BY created_at ASC').all();
  return rows.map(formatPublicUser);
}

function getPrimaryAdminUser() {
  const db = getDb();
  const row = db
    .prepare("SELECT * FROM users WHERE role = 'admin' AND is_active = 1 ORDER BY created_at ASC LIMIT 1")
    .get();
  return formatPublicUser(row);
}

function createUser({ username, fullName, password, role = 'operador' }, actor, ipAddress = null) {
  const db = getDb();
  const cleanUser = String(username || '').trim();
  const cleanName = String(fullName || '').trim();
  const cleanRole = String(role || 'operador').trim().toLowerCase();

  if (!USERNAME_REGEX.test(cleanUser)) {
    throw Object.assign(
      new Error('El usuario debe tener entre 3 y 32 caracteres (letras, números, punto, guion o guion bajo).'),
      { status: 400 }
    );
  }
  if (cleanName.length < 2) {
    throw Object.assign(new Error('Ingresa el nombre completo del perfil.'), { status: 400 });
  }
  if (!password || String(password).length < 6) {
    throw Object.assign(new Error('La contraseña debe tener al menos 6 caracteres.'), { status: 400 });
  }
  if (!VALID_ROLES.includes(cleanRole)) {
    throw Object.assign(new Error('Rol inválido. Usa admin, operador o visor.'), { status: 400 });
  }

  const existing = db.prepare('SELECT id FROM users WHERE username = ? COLLATE NOCASE').get(cleanUser);
  if (existing) {
    throw Object.assign(new Error(`El usuario "@${cleanUser}" ya existe.`), { status: 409 });
  }

  const now = new Date().toISOString();
  const id = crypto.randomUUID();
  const passwordHash = hashPassword(password);

  runTransaction(db, () => {
    db.prepare(`
      INSERT INTO users (
        id, username, full_name, role, password_hash, is_active, created_by, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?)
    `).run(id, cleanUser, cleanName, cleanRole, passwordHash, actor?.username || 'admin', now, now);

    recordAuditLog({
      actor,
      action: 'USER_CREATE',
      entityType: 'user',
      entityId: id,
      entityLabel: `${cleanName} (@${cleanUser})`,
      changes: { role: cleanRole, isActive: true },
      ipAddress
    });
  });

  const created = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  return formatPublicUser(created);
}

function updateUser(id, updates, actor, ipAddress = null) {
  const db = getDb();
  const existing = db.prepare('SELECT * FROM users WHERE id = ?').get(String(id));
  if (!existing) {
    throw Object.assign(new Error('Perfil no encontrado.'), { status: 404 });
  }

  const nextFullName =
    typeof updates.fullName === 'string' && updates.fullName.trim().length >= 2
      ? updates.fullName.trim()
      : existing.full_name;
  const nextRole =
    typeof updates.role === 'string'
      ? updates.role.trim().toLowerCase()
      : existing.role;
  const nextActive =
    typeof updates.isActive === 'boolean' ? (updates.isActive ? 1 : 0) : existing.is_active;

  if (!VALID_ROLES.includes(nextRole)) {
    throw Object.assign(new Error('Rol inválido.'), { status: 400 });
  }

  if (existing.id === actor?.id && nextActive === 0) {
    throw Object.assign(new Error('No puedes desactivar tu propio usuario administrador.'), { status: 400 });
  }

  const activeAdminCount =
    db.prepare("SELECT COUNT(*) AS cnt FROM users WHERE role = 'admin' AND is_active = 1").get()?.cnt || 0;
  const wasActiveAdmin = existing.role === 'admin' && existing.is_active === 1;
  const willBeActiveAdmin = nextRole === 'admin' && nextActive === 1;
  if (wasActiveAdmin && !willBeActiveAdmin && activeAdminCount <= 1) {
    throw Object.assign(new Error('Debe quedar al menos un administrador activo en el sistema.'), { status: 400 });
  }

  const hasNewPassword = typeof updates.password === 'string' && updates.password.length > 0;
  if (hasNewPassword && updates.password.length < 6) {
    throw Object.assign(new Error('La nueva contraseña debe tener al menos 6 caracteres.'), { status: 400 });
  }

  const now = new Date().toISOString();
  const nextPasswordHash = hasNewPassword ? hashPassword(updates.password) : existing.password_hash;
  const changes = {};
  if (nextFullName !== existing.full_name) {
    changes.fullName = { before: existing.full_name, after: nextFullName };
  }
  if (nextRole !== existing.role) {
    changes.role = { before: existing.role, after: nextRole };
  }
  if (nextActive !== existing.is_active) {
    changes.isActive = { before: Boolean(existing.is_active), after: Boolean(nextActive) };
  }
  if (hasNewPassword) {
    changes.passwordReset = true;
  }

  runTransaction(db, () => {
    db.prepare(`
      UPDATE users
      SET full_name = ?, role = ?, password_hash = ?, is_active = ?, updated_at = ?
      WHERE id = ?
    `).run(nextFullName, nextRole, nextPasswordHash, nextActive, now, existing.id);

    if (nextActive === 0 || hasNewPassword || nextRole !== existing.role) {
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(existing.id);
    }

    if (Object.keys(changes).length > 0) {
      const action =
        nextActive !== existing.is_active
          ? nextActive === 1
            ? 'USER_ENABLE'
            : 'USER_DISABLE'
          : 'USER_UPDATE';
      recordAuditLog({
        actor,
        action,
        entityType: 'user',
        entityId: existing.id,
        entityLabel: `${nextFullName} (@${existing.username})`,
        changes,
        ipAddress
      });
    }
  });

  const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(existing.id);
  return formatPublicUser(updated);
}

function changeOwnPassword(
  userId,
  currentPassword,
  newPassword,
  actor,
  ipAddress = null,
  currentSessionTokenHash = null
) {
  const db = getDb();
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(String(userId));
  if (!row) {
    throw Object.assign(new Error('Usuario no encontrado.'), { status: 404 });
  }
  if (!verifyPassword(currentPassword, row.password_hash)) {
    throw Object.assign(new Error('La contraseña actual es incorrecta.'), { status: 400 });
  }
  if (!newPassword || String(newPassword).length < 6) {
    throw Object.assign(new Error('La nueva contraseña debe tener al menos 6 caracteres.'), { status: 400 });
  }

  const now = new Date().toISOString();
  const nextHash = hashPassword(newPassword);
  runTransaction(db, () => {
    db.prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?').run(nextHash, now, row.id);
    if (currentSessionTokenHash) {
      db.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?').run(
        row.id,
        currentSessionTokenHash
      );
    } else {
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(row.id);
    }
    recordAuditLog({
      actor,
      action: 'PASSWORD_CHANGE',
      entityType: 'user',
      entityId: row.id,
      entityLabel: `${row.full_name} (@${row.username})`,
      changes: { selfService: true },
      ipAddress
    });
  });
}

module.exports = {
  ensureInitialAdmin,
  listUsers,
  getPrimaryAdminUser,
  createUser,
  updateUser,
  changeOwnPassword
};
