const { getDb, runTransaction, upsertLeadRow } = require('./connection');
const { recordAuditLog } = require('./repositories/auditLogsRepo');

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
  backfillUnassignedHistoryToAdmin
};
