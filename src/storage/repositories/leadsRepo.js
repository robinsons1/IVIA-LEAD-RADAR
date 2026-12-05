const { getDb, runTransaction, upsertLeadRow } = require('../connection');

function getLeadsCount() {
  const db = getDb();
  const row = db.prepare('SELECT COUNT(*) AS cnt FROM leads').get();
  return row?.cnt || 0;
}

function loadLeads() {
  const db = getDb();
  const rows = db.prepare('SELECT payload_json FROM leads ORDER BY created_at DESC, rowid ASC').all();
  const list = [];
  for (const row of rows) {
    try {
      list.push(JSON.parse(row.payload_json));
    } catch (_) {}
  }
  return list;
}

function saveLeads(leads) {
  const db = getDb();
  runTransaction(db, () => {
    db.exec('DELETE FROM leads');
    for (const lead of leads) {
      if (lead && lead.id) {
        upsertLeadRow(db, lead);
      }
    }
  });
}

function loadLeadById(id) {
  const db = getDb();
  const row = db.prepare('SELECT payload_json FROM leads WHERE id = ?').get(String(id));
  if (!row) return null;
  try {
    return JSON.parse(row.payload_json);
  } catch (_) {
    return null;
  }
}

module.exports = {
  getLeadsCount,
  loadLeads,
  saveLeads,
  loadLeadById
};
