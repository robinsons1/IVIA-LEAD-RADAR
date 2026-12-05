const fs = require('fs');

function migrateJsonToSqliteIfEmpty(
  db,
  { legacyLeadsFile, legacyProgressFile, runTransaction, upsertLeadRow }
) {
  const countRow = db.prepare('SELECT COUNT(*) AS cnt FROM leads').get();
  if ((countRow?.cnt || 0) === 0 && fs.existsSync(legacyLeadsFile)) {
    try {
      const raw = fs.readFileSync(legacyLeadsFile, 'utf8');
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
        console.log(
          `[SQLite] Migración automática completada: ${parsed.length} prospectos importados desde leads.json.`
        );
      }
    } catch (err) {
      console.error('[SQLite] Error migrando leads.json:', err.message);
    }
  }

  const progRow = db.prepare('SELECT id FROM scrape_progress WHERE id = 1').get();
  if (!progRow && fs.existsSync(legacyProgressFile)) {
    try {
      const rawProg = fs.readFileSync(legacyProgressFile, 'utf8');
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

module.exports = {
  migrateJsonToSqliteIfEmpty
};
