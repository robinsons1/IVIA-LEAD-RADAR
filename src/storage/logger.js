const fs = require('fs');
const path = require('path');
const { OUTPUT_DIR, ensureDirs } = require('./sqlite');

const LOG_FILE = path.join(OUTPUT_DIR, 'scrape.log');

/**
 * Registro dual en consola y archivo output/scrape.log
 */
function logMessage(level, message, onEvent = null) {
  ensureDirs();
  const timestamp = new Date().toISOString();
  const line = `${timestamp} [${level.toUpperCase()}] ${message}`;
  console.log(line);
  try {
    fs.appendFileSync(LOG_FILE, line + '\n', 'utf8');
  } catch (_) {}
  if (typeof onEvent === 'function') {
    onEvent({ type: 'log', level, message, timestamp });
  }
}

module.exports = {
  LOG_FILE,
  logMessage
};
