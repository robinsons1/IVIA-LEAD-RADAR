const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

const ROOT_DIR = path.resolve(__dirname, '../..');
const DATA_DIR = path.join(ROOT_DIR, 'data');
const OUTPUT_DIR = path.join(ROOT_DIR, 'output');
const DEFAULT_DB_PATH = path.join(DATA_DIR, 'radar.sqlite');
const LEGACY_LEADS_FILE = path.join(DATA_DIR, 'leads.json');
const LEGACY_PROGRESS_FILE = path.join(DATA_DIR, 'progress.json');

let dbInstance = null;
let dbInstancePath = null;
let migrationChecked = false;

function ensureDirs(customDbPath = null) {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(OUTPUT_DIR)) fs.mkdirSync(OUTPUT_DIR, { recursive: true });
  if (customDbPath) {
    const dir = path.dirname(path.resolve(customDbPath));
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  }
}

function getDbPath() {
  return process.env.DB_PATH ? path.resolve(process.env.DB_PATH) : DEFAULT_DB_PATH;
}

function initSchema(db) {
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    PRAGMA busy_timeout = 5000;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      username TEXT NOT NULL UNIQUE COLLATE NOCASE,
      full_name TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('admin', 'operador', 'visor')),
      password_hash TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_by TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      last_login_at TEXT
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at TEXT NOT NULL,
      ip_address TEXT,
      user_agent TEXT,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);
    CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at);

    CREATE TABLE IF NOT EXISTS leads (
      id TEXT PRIMARY KEY,
      dedup_key TEXT,
      name TEXT,
      city TEXT,
      phone TEXT,
      crm_status TEXT,
      priority TEXT,
      score INTEGER,
      next_follow_up_at TEXT,
      created_by_id TEXT,
      created_by_name TEXT,
      updated_by_id TEXT,
      updated_by_name TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      payload_json TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_leads_dedup_key ON leads(dedup_key);
    CREATE INDEX IF NOT EXISTS idx_leads_crm_status ON leads(crm_status);
    CREATE INDEX IF NOT EXISTS idx_leads_score ON leads(score DESC);
    CREATE INDEX IF NOT EXISTS idx_leads_updated_at ON leads(updated_at DESC);

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      created_at TEXT NOT NULL,
      user_id TEXT,
      username TEXT NOT NULL,
      user_full_name TEXT NOT NULL,
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT,
      entity_label TEXT,
      changes_json TEXT,
      ip_address TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_audit_created_at ON audit_logs(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_audit_user_id ON audit_logs(user_id);
    CREATE INDEX IF NOT EXISTS idx_audit_entity_id ON audit_logs(entity_id);
    CREATE INDEX IF NOT EXISTS idx_audit_action ON audit_logs(action);

    CREATE TABLE IF NOT EXISTS scrape_progress (
      id INTEGER PRIMARY KEY CHECK(id = 1),
      payload_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);
}

function runTransaction(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn(db);
    db.exec('COMMIT');
    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch (_) {}
    throw err;
  }
}

function extractLeadRowParams(lead) {
  const now = new Date().toISOString();
  return {
    id: String(lead.id),
    dedupKey: lead.dedupKey ? String(lead.dedupKey) : null,
    name: lead.name ? String(lead.name) : '',
    city: lead.city ? String(lead.city) : '',
    phone: lead.phone ? String(lead.phone) : '',
    crmStatus: lead.crmStatus ? String(lead.crmStatus) : 'nuevo',
    priority: lead.priority ? String(lead.priority) : 'MEDIA',
    score: Number.isFinite(Number(lead.score)) ? Number(lead.score) : 0,
    nextFollowUpAt: lead.nextFollowUpAt ? String(lead.nextFollowUpAt) : null,
    createdById: lead.createdBy?.id ? String(lead.createdBy.id) : null,
    createdByName: lead.createdBy?.fullName ? String(lead.createdBy.fullName) : null,
    updatedById: lead.updatedBy?.id ? String(lead.updatedBy.id) : null,
    updatedByName: lead.updatedBy?.fullName ? String(lead.updatedBy.fullName) : null,
    createdAt: lead.createdAt ? String(lead.createdAt) : now,
    updatedAt: lead.updatedAt ? String(lead.updatedAt) : now,
    payloadJson: JSON.stringify(lead)
  };
}

function upsertLeadRow(db, lead) {
  const p = extractLeadRowParams(lead);
  db.prepare(`
    INSERT INTO leads (
      id, dedup_key, name, city, phone, crm_status, priority, score,
      next_follow_up_at, created_by_id, created_by_name, updated_by_id, updated_by_name,
      created_at, updated_at, payload_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      dedup_key = excluded.dedup_key,
      name = excluded.name,
      city = excluded.city,
      phone = excluded.phone,
      crm_status = excluded.crm_status,
      priority = excluded.priority,
      score = excluded.score,
      next_follow_up_at = excluded.next_follow_up_at,
      created_by_id = COALESCE(leads.created_by_id, excluded.created_by_id),
      created_by_name = COALESCE(leads.created_by_name, excluded.created_by_name),
      updated_by_id = excluded.updated_by_id,
      updated_by_name = excluded.updated_by_name,
      updated_at = excluded.updated_at,
      payload_json = excluded.payload_json
  `).run(
    p.id,
    p.dedupKey,
    p.name,
    p.city,
    p.phone,
    p.crmStatus,
    p.priority,
    p.score,
    p.nextFollowUpAt,
    p.createdById,
    p.createdByName,
    p.updatedById,
    p.updatedByName,
    p.createdAt,
    p.updatedAt,
    p.payloadJson
  );
}

function migrateJsonToSqliteIfEmpty(db) {
  if (migrationChecked) return;
  migrationChecked = true;

  const countRow = db.prepare('SELECT COUNT(*) AS cnt FROM leads').get();
  if ((countRow?.cnt || 0) === 0 && fs.existsSync(LEGACY_LEADS_FILE)) {
    try {
      const raw = fs.readFileSync(LEGACY_LEADS_FILE, 'utf8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        runTransaction(db, () => {
          for (const lead of parsed) {
            if (lead && lead.id) {
              upsertLeadRow(db, lead);
            }
          }
          db.prepare(`
            INSERT INTO audit_logs (
              created_at, user_id, username, user_full_name,
              action, entity_type, entity_id, entity_label, changes_json, ip_address
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `).run(
            new Date().toISOString(),
            null,
            'sistema',
            'Migración Automática',
            'MIGRATE_JSON',
            'system',
            null,
            `Migrados ${parsed.length} prospectos desde leads.json`,
            JSON.stringify({ migratedLeads: parsed.length }),
            '127.0.0.1'
          );
        });
        console.log(`[SQLite] Migración automática completada: ${parsed.length} prospectos importados desde leads.json.`);
      }
    } catch (err) {
      console.error('[SQLite] Error migrando leads.json:', err.message);
    }
  }

  const progRow = db.prepare('SELECT id FROM scrape_progress WHERE id = 1').get();
  if (!progRow && fs.existsSync(LEGACY_PROGRESS_FILE)) {
    try {
      const rawProg = fs.readFileSync(LEGACY_PROGRESS_FILE, 'utf8');
      const parsedProg = JSON.parse(rawProg);
      if (parsedProg && typeof parsedProg === 'object') {
        db.prepare(`
          INSERT OR REPLACE INTO scrape_progress (id, payload_json, updated_at)
          VALUES (1, ?, ?)
        `).run(JSON.stringify(parsedProg), parsedProg.updatedAt || new Date().toISOString());
      }
    } catch (err) {
      console.error('[SQLite] Error migrando progress.json:', err.message);
    }
  }
}

function getDb() {
  const targetPath = getDbPath();
  if (dbInstance && dbInstancePath === targetPath) {
    return dbInstance;
  }
  if (dbInstance && dbInstancePath !== targetPath) {
    try {
      dbInstance.close();
    } catch (_) {}
    dbInstance = null;
    migrationChecked = false;
  }

  ensureDirs(targetPath);
  const db = new DatabaseSync(targetPath);
  initSchema(db);
  dbInstance = db;
  dbInstancePath = targetPath;
  migrateJsonToSqliteIfEmpty(db);
  return dbInstance;
}

function closeDb() {
  if (dbInstance) {
    try {
      dbInstance.close();
    } catch (_) {}
    dbInstance = null;
    dbInstancePath = null;
    migrationChecked = false;
  }
}

function recordAuditLog({
  actor = null,
  action,
  entityType = 'system',
  entityId = null,
  entityLabel = null,
  changes = null,
  ipAddress = null
}) {
  const db = getDb();
  const userId = actor?.id || null;
  const username = actor?.username || 'sistema';
  const userFullName = actor?.fullName || actor?.username || 'Sistema';
  const changesJson = changes ? JSON.stringify(changes) : null;

  db.prepare(`
    INSERT INTO audit_logs (
      created_at, user_id, username, user_full_name,
      action, entity_type, entity_id, entity_label, changes_json, ip_address
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    new Date().toISOString(),
    userId,
    username,
    userFullName,
    String(action),
    String(entityType),
    entityId ? String(entityId) : null,
    entityLabel ? String(entityLabel) : null,
    changesJson,
    ipAddress ? String(ipAddress) : null
  );
}

function formatAuditRow(row) {
  let changes = null;
  if (row.changes_json) {
    try {
      changes = JSON.parse(row.changes_json);
    } catch (_) {
      changes = null;
    }
  }
  return {
    id: row.id,
    createdAt: row.created_at,
    userId: row.user_id,
    username: row.username,
    userFullName: row.user_full_name,
    action: row.action,
    entityType: row.entity_type,
    entityId: row.entity_id,
    entityLabel: row.entity_label,
    changes,
    ipAddress: row.ip_address
  };
}

function listAuditLogs({
  userId = '',
  action = '',
  entityId = '',
  search = '',
  limit = 100,
  offset = 0
} = {}) {
  const db = getDb();
  const clauses = [];
  const params = [];

  if (userId) {
    clauses.push('user_id = ?');
    params.push(String(userId));
  }
  if (action) {
    clauses.push('action = ?');
    params.push(String(action));
  }
  if (entityId) {
    clauses.push('entity_id = ?');
    params.push(String(entityId));
  }
  if (search) {
    const term = `%${String(search).trim()}%`;
    clauses.push('(username LIKE ? OR user_full_name LIKE ? OR entity_label LIKE ? OR changes_json LIKE ?)');
    params.push(term, term, term, term);
  }

  const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
  const safeLimit = Math.max(1, Math.min(500, Number(limit) || 100));
  const safeOffset = Math.max(0, Number(offset) || 0);

  const totalRow = db.prepare(`SELECT COUNT(*) AS cnt FROM audit_logs ${whereSql}`).get(...params);
  const rows = db
    .prepare(
      `SELECT id, created_at, user_id, username, user_full_name, action, entity_type, entity_id, entity_label, changes_json, ip_address
       FROM audit_logs ${whereSql}
       ORDER BY id DESC
       LIMIT ? OFFSET ?`
    )
    .all(...params, safeLimit, safeOffset);

  return {
    total: totalRow?.cnt || 0,
    logs: rows.map(formatAuditRow)
  };
}

function createWalSnapshot(targetPath) {
  const db = getDb();
  const resolved = path.resolve(targetPath);
  const dir = path.dirname(resolved);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  if (fs.existsSync(resolved)) {
    fs.unlinkSync(resolved);
  }

  const escaped = resolved.replace(/'/g, "''");
  db.exec(`VACUUM INTO '${escaped}'`);

  const verifyDb = new DatabaseSync(resolved, { readOnly: true });
  try {
    const check = verifyDb.prepare('PRAGMA integrity_check;').get();
    const ok = check && (check.integrity_check === 'ok' || Object.values(check)[0] === 'ok');
    if (!ok) {
      throw new Error('PRAGMA integrity_check falló sobre el snapshot generado');
    }
  } finally {
    verifyDb.close();
  }

  const stats = fs.statSync(resolved);
  return {
    file: resolved,
    sizeBytes: stats.size,
    integrity: 'ok'
  };
}

function backfillUnassignedHistoryToAdmin(adminUser) {
  if (!adminUser || !adminUser.id) return { updatedLeads: 0, updatedAuditLogs: 0 };
  const db = getDb();
  const adminActor = {
    id: String(adminUser.id),
    username: String(adminUser.username),
    fullName: String(adminUser.fullName || adminUser.username)
  };

  let updatedLeads = 0;
  let updatedAuditLogs = 0;

  runTransaction(db, () => {
    const rows = db
      .prepare('SELECT id, created_by_id, updated_by_id, payload_json FROM leads')
      .all();

    for (const row of rows) {
      let lead;
      try {
        lead = JSON.parse(row.payload_json);
      } catch (_) {
        continue;
      }
      if (!lead || !lead.id) continue;

      let changed = !row.created_by_id || !row.updated_by_id;

      if (!lead.createdBy || !lead.createdBy.id) {
        lead.createdBy = { ...adminActor };
        changed = true;
      }
      if (!lead.updatedBy || !lead.updatedBy.id) {
        lead.updatedBy = { ...adminActor };
        changed = true;
      }

      if (Array.isArray(lead.contactHistory) && lead.contactHistory.length > 0) {
        let contactChanged = false;
        lead.contactHistory = lead.contactHistory.map((item) => {
          if (item && !item.userName) {
            contactChanged = true;
            return {
              ...item,
              userId: item.userId || adminActor.id,
              username: item.username || adminActor.username,
              userName: adminActor.fullName
            };
          }
          return item;
        });
        if (contactChanged) changed = true;
      }

      if (changed) {
        upsertLeadRow(db, lead);
        updatedLeads += 1;
      }
    }

    const resAudit = db
      .prepare(
        `UPDATE audit_logs
         SET user_id = ?, username = ?, user_full_name = ?
         WHERE user_id IS NULL AND username = 'sistema'`
      )
      .run(adminActor.id, adminActor.username, adminActor.fullName);
    updatedAuditLogs = Number(resAudit?.changes || 0);

    if (updatedLeads > 0 || updatedAuditLogs > 0) {
      recordAuditLog({
        actor: adminActor,
        action: 'HISTORY_BACKFILL',
        entityType: 'system',
        entityLabel: `Historial asignado a ${adminActor.fullName}`,
        changes: {
          updatedLeads,
          updatedAuditLogs
        },
        ipAddress: '127.0.0.1'
      });
    }
  });

  if (updatedLeads > 0 || updatedAuditLogs > 0) {
    console.log(
      `[SQLite] Historial previo asignado a @${adminActor.username}: ${updatedLeads} prospectos, ${updatedAuditLogs} eventos.`
    );
  }

  return { updatedLeads, updatedAuditLogs };
}

module.exports = {
  ROOT_DIR,
  DATA_DIR,
  OUTPUT_DIR,
  DEFAULT_DB_PATH,
  LEGACY_LEADS_FILE,
  LEGACY_PROGRESS_FILE,
  ensureDirs,
  getDbPath,
  getDb,
  closeDb,
  runTransaction,
  upsertLeadRow,
  recordAuditLog,
  listAuditLogs,
  createWalSnapshot,
  backfillUnassignedHistoryToAdmin
};
