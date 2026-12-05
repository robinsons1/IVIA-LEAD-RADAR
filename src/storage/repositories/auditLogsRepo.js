const { getDb } = require('../connection');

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
  since = '',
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
  if (since && String(since).trim()) {
    clauses.push('created_at >= ?');
    params.push(String(since).trim());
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

module.exports = {
  recordAuditLog,
  listAuditLogs
};
