const { getDb } = require('../storage/connection');
const { recordAuditLog } = require('../storage/repositories/auditLogsRepo');
const { formatPublicUser } = require('../auth/security');

const lastSeenTouchCache = new Map();
const lastAccessLogCache = new Map();

function markUserActivityNow(userId) {
  if (!userId) return;
  const uid = String(userId);
  const nowMs = Date.now();
  lastSeenTouchCache.set(uid, nowMs);
  lastAccessLogCache.set(uid, nowMs);
}

function touchUserLastSeen(userId, options = {}) {
  if (!userId) return null;
  const uid = String(userId);
  const minIntervalMs = Number(options.minIntervalMs) || 0;
  const nowMs = Date.now();
  const prevMs = lastSeenTouchCache.get(uid) || 0;

  if (minIntervalMs > 0 && prevMs && nowMs - prevMs < minIntervalMs) {
    return new Date(prevMs).toISOString();
  }

  const nowIso = new Date(nowMs).toISOString();
  const db = getDb();
  db.prepare('UPDATE users SET last_seen_at = ? WHERE id = ?').run(nowIso, uid);
  lastSeenTouchCache.set(uid, nowMs);
  return nowIso;
}

function recordCrmAccessIfDue(user, ipAddress = null, options = {}) {
  if (!user || !user.id) return false;
  const uid = String(user.id);
  const minIntervalMs = Number(options.minIntervalMs) || 30 * 60 * 1000;
  const nowMs = Date.now();

  let prevMs = lastAccessLogCache.get(uid) || 0;
  if (!prevMs) {
    const db = getDb();
    const row = db
      .prepare(
        `SELECT created_at
         FROM audit_logs
         WHERE user_id = ? AND action IN ('CRM_ACCESS', 'LOGIN')
         ORDER BY id DESC
         LIMIT 1`
      )
      .get(uid);
    if (row?.created_at) {
      const parsed = Date.parse(row.created_at);
      if (Number.isFinite(parsed)) {
        prevMs = parsed;
        lastAccessLogCache.set(uid, parsed);
      }
    }
  }

  if (prevMs && nowMs - prevMs < minIntervalMs) {
    return false;
  }

  recordAuditLog({
    actor: user,
    action: 'CRM_ACCESS',
    entityType: 'session',
    entityId: uid,
    entityLabel: `${user.fullName} (@${user.username})`,
    changes: { detalle: 'Abrió el CRM' },
    ipAddress
  });
  lastAccessLogCache.set(uid, nowMs);
  return true;
}

function listUsersWithActivity() {
  const db = getDb();
  const users = db.prepare('SELECT * FROM users ORDER BY created_at ASC').all().map(formatPublicUser);
  if (users.length === 0) return [];

  const countRows = db
    .prepare(
      `SELECT user_id, action, COUNT(*) AS cnt
       FROM audit_logs
       WHERE user_id IS NOT NULL
       GROUP BY user_id, action`
    )
    .all();

  const countsByUser = new Map();
  for (const row of countRows) {
    const uid = String(row.user_id);
    if (!countsByUser.has(uid)) countsByUser.set(uid, {});
    countsByUser.get(uid)[row.action] = Number(row.cnt) || 0;
  }

  const latestRows = db
    .prepare(
      `SELECT a.user_id, a.action, a.entity_label, a.created_at
       FROM audit_logs a
       INNER JOIN (
         SELECT user_id, MAX(id) AS max_id
         FROM audit_logs
         WHERE user_id IS NOT NULL
         GROUP BY user_id
       ) latest ON a.id = latest.max_id`
    )
    .all();

  const latestByUser = new Map();
  for (const row of latestRows) {
    latestByUser.set(String(row.user_id), {
      action: row.action,
      entityLabel: row.entity_label || '',
      createdAt: row.created_at
    });
  }

  return users.map((user) => {
    const counts = countsByUser.get(String(user.id)) || {};
    const totalActions = Object.values(counts).reduce((acc, n) => acc + (Number(n) || 0), 0);
    return {
      ...user,
      activity: {
        totalActions,
        crmVisits: (counts.CRM_ACCESS || 0) + (counts.LOGIN || 0),
        messagesSent: counts.LEAD_CONTACT_RECORDED || 0,
        crmUpdates: (counts.LEAD_UPDATE_CRM || 0) + (counts.LEAD_EDIT_INFO || 0),
        reaudits: counts.LEAD_REAUDIT || 0,
        searches: counts.SCRAPE_START || 0,
        leadsCreated: counts.LEAD_CREATE || 0,
        exports: (counts.EXPORT_XLSX || 0) + (counts.EXPORT_CSV || 0),
        lastAction: latestByUser.get(String(user.id)) || null
      }
    };
  });
}

module.exports = {
  markUserActivityNow,
  touchUserLastSeen,
  recordCrmAccessIfDue,
  listUsersWithActivity
};
