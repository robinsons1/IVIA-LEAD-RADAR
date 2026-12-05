const crypto = require('crypto');
const { getDb, runTransaction } = require('../connection');
const { recordAuditLog } = require('./auditLogsRepo');

const VALID_TEMPLATE_CATEGORIES = [
  'primer_contacto',
  'seguimiento',
  'sin_web',
  'correo_corporativo',
  'tienda_online',
  'respuesta_rapida'
];

function formatTemplateRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    ownerUserId: row.owner_user_id,
    ownerName: row.owner_name,
    title: row.title,
    category: row.category,
    body: row.body,
    isShared: Boolean(row.is_shared),
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function listTemplatesForUser(userId) {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT * FROM message_templates
       WHERE owner_user_id = ? OR is_shared = 1
       ORDER BY (owner_user_id = ?) DESC, updated_at DESC`
    )
    .all(String(userId), String(userId));
  return rows.map(formatTemplateRow);
}

function createTemplate({ title, category = 'primer_contacto', body, isShared = false }, actor, ipAddress = null) {
  const db = getDb();
  const cleanTitle = String(title || '').trim();
  const cleanBody = String(body || '').trim();
  const cleanCat = VALID_TEMPLATE_CATEGORIES.includes(String(category || '').trim())
    ? String(category).trim()
    : 'primer_contacto';
  const sharedFlag = actor?.role === 'admin' && Boolean(isShared) ? 1 : 0;

  if (cleanTitle.length < 2 || cleanTitle.length > 80) {
    throw Object.assign(new Error('El título del mensaje debe tener entre 2 y 80 caracteres.'), { status: 400 });
  }
  if (cleanBody.length < 5 || cleanBody.length > 2500) {
    throw Object.assign(new Error('El contenido del mensaje debe tener entre 5 y 2500 caracteres.'), { status: 400 });
  }

  const now = new Date().toISOString();
  const id = crypto.randomUUID();
  const ownerName = actor.fullName || actor.username;

  runTransaction(db, () => {
    db.prepare(`
      INSERT INTO message_templates (
        id, owner_user_id, owner_name, title, category, body, is_shared, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, actor.id, ownerName, cleanTitle, cleanCat, cleanBody, sharedFlag, now, now);

    recordAuditLog({
      actor,
      action: 'TEMPLATE_CREATE',
      entityType: 'template',
      entityId: id,
      entityLabel: cleanTitle,
      changes: { category: cleanCat, isShared: Boolean(sharedFlag) },
      ipAddress
    });
  });

  const row = db.prepare('SELECT * FROM message_templates WHERE id = ?').get(id);
  return formatTemplateRow(row);
}

function updateTemplate(id, updates, actor, ipAddress = null) {
  const db = getDb();
  const existing = db.prepare('SELECT * FROM message_templates WHERE id = ?').get(String(id));
  if (!existing) {
    throw Object.assign(new Error('Mensaje personalizado no encontrado.'), { status: 404 });
  }
  if (existing.owner_user_id !== actor.id && actor.role !== 'admin') {
    throw Object.assign(new Error('Solo el creador o un administrador puede editar este mensaje.'), { status: 403 });
  }

  const nextTitle =
    typeof updates.title === 'string' ? updates.title.trim() : existing.title;
  const nextBody =
    typeof updates.body === 'string' ? updates.body.trim() : existing.body;
  const nextCat =
    typeof updates.category === 'string' && VALID_TEMPLATE_CATEGORIES.includes(updates.category.trim())
      ? updates.category.trim()
      : existing.category;
  const nextShared =
    actor.role === 'admin' && typeof updates.isShared === 'boolean'
      ? updates.isShared
        ? 1
        : 0
      : existing.is_shared;

  if (nextTitle.length < 2 || nextTitle.length > 80) {
    throw Object.assign(new Error('El título del mensaje debe tener entre 2 y 80 caracteres.'), { status: 400 });
  }
  if (nextBody.length < 5 || nextBody.length > 2500) {
    throw Object.assign(new Error('El contenido del mensaje debe tener entre 5 y 2500 caracteres.'), { status: 400 });
  }

  const now = new Date().toISOString();
  runTransaction(db, () => {
    db.prepare(`
      UPDATE message_templates
      SET title = ?, category = ?, body = ?, is_shared = ?, updated_at = ?
      WHERE id = ?
    `).run(nextTitle, nextCat, nextBody, nextShared, now, existing.id);

    recordAuditLog({
      actor,
      action: 'TEMPLATE_UPDATE',
      entityType: 'template',
      entityId: existing.id,
      entityLabel: nextTitle,
      changes: {
        title: nextTitle !== existing.title ? { before: existing.title, after: nextTitle } : undefined,
        category: nextCat !== existing.category ? { before: existing.category, after: nextCat } : undefined,
        isShared: Boolean(nextShared)
      },
      ipAddress
    });
  });

  const row = db.prepare('SELECT * FROM message_templates WHERE id = ?').get(existing.id);
  return formatTemplateRow(row);
}

function deleteTemplate(id, actor, ipAddress = null) {
  const db = getDb();
  const existing = db.prepare('SELECT * FROM message_templates WHERE id = ?').get(String(id));
  if (!existing) {
    throw Object.assign(new Error('Mensaje personalizado no encontrado.'), { status: 404 });
  }
  if (existing.owner_user_id !== actor.id && actor.role !== 'admin') {
    throw Object.assign(new Error('Solo el creador o un administrador puede eliminar este mensaje.'), { status: 403 });
  }

  runTransaction(db, () => {
    db.prepare('DELETE FROM message_templates WHERE id = ?').run(existing.id);
    recordAuditLog({
      actor,
      action: 'TEMPLATE_DELETE',
      entityType: 'template',
      entityId: existing.id,
      entityLabel: existing.title,
      changes: null,
      ipAddress
    });
  });
  return true;
}

module.exports = {
  listTemplatesForUser,
  createTemplate,
  updateTemplate,
  deleteTemplate
};
