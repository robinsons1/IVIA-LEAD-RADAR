const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');
const { migrateJsonToSqliteIfEmpty } = require('./migrations');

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
      last_login_at TEXT,
      last_seen_at TEXT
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

    CREATE TABLE IF NOT EXISTS message_templates (
      id TEXT PRIMARY KEY,
      owner_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      owner_name TEXT NOT NULL,
      title TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'primer_contacto',
      body TEXT NOT NULL,
      is_shared INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_templates_owner ON message_templates(owner_user_id);
  `);

  const userColumns = db.prepare('PRAGMA table_info(users)').all();
  if (!userColumns.some((col) => col.name === 'last_seen_at')) {
    db.exec('ALTER TABLE users ADD COLUMN last_seen_at TEXT;');
    db.exec(
      'UPDATE users SET last_seen_at = last_login_at WHERE last_seen_at IS NULL AND last_login_at IS NOT NULL;'
    );
  }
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
      next_follow_up_at, created_by_id, created_by_name, updated_by_id,
      updated_by_name, created_at, updated_at, payload_json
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
  if (!migrationChecked) {
    migrationChecked = true;
    migrateJsonToSqliteIfEmpty(db, {
      legacyLeadsFile: LEGACY_LEADS_FILE,
      legacyProgressFile: LEGACY_PROGRESS_FILE,
      runTransaction,
      upsertLeadRow
    });
  }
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
  createWalSnapshot
};
