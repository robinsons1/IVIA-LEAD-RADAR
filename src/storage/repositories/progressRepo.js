const { getDb } = require('../connection');

function loadProgress() {
  const db = getDb();
  const row = db.prepare('SELECT payload_json FROM scrape_progress WHERE id = 1').get();
  if (!row) {
    return {
      query: '',
      location: '',
      completedUrls: [],
      lastIndex: 0,
      status: 'idle',
      updatedAt: null
    };
  }
  try {
    return JSON.parse(row.payload_json);
  } catch (_) {
    return { query: '', location: '', completedUrls: [], lastIndex: 0, status: 'idle', updatedAt: null };
  }
}

function saveProgress(progress) {
  const db = getDb();
  const now = new Date().toISOString();
  const payload = {
    ...progress,
    updatedAt: now
  };
  db.prepare(`
    INSERT INTO scrape_progress (id, payload_json, updated_at)
    VALUES (1, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      payload_json = excluded.payload_json,
      updated_at = excluded.updated_at
  `).run(JSON.stringify(payload), now);
}

module.exports = {
  loadProgress,
  saveProgress
};
