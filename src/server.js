const path = require('path');
const express = require('express');
const { getDb } = require('./storage/connection');
const { backfillUnassignedHistoryToAdmin } = require('./storage/backfill');
const { ensureInitialAdmin, getPrimaryAdminUser } = require('./services/userAdminService');
const { rescoreAndMigrateLeads } = require('./services/leadService');
const {
  applyCorsIfConfigured,
  securityHeadersMiddleware,
  csrfOriginMiddleware
} = require('./http/middleware/security');
const systemRoutes = require('./http/routes/systemRoutes');
const authRoutes = require('./http/routes/authRoutes');
const scrapeRoutes = require('./http/routes/scrapeRoutes');
const leadsRoutes = require('./http/routes/leadsRoutes');
const exportRoutes = require('./http/routes/exportRoutes');
const templatesRoutes = require('./http/routes/templatesRoutes');
const adminRoutes = require('./http/routes/adminRoutes');

const app = express();
const PORT = process.env.PORT || 3000;

app.disable('x-powered-by');
app.set('trust proxy', 1);

applyCorsIfConfigured(app);
app.use(securityHeadersMiddleware);
app.use('/api', csrfOriginMiddleware);
app.use(express.json({ limit: '2mb' }));
app.use(express.static(path.join(__dirname, '../public')));

app.use(systemRoutes);
app.use(authRoutes);
app.use(scrapeRoutes);
app.use(leadsRoutes);
app.use(exportRoutes);
app.use(templatesRoutes);
app.use(adminRoutes);

function initializeApp() {
  getDb();
  ensureInitialAdmin();
  rescoreAndMigrateLeads({ onlyIfNeeded: true });
  const primaryAdmin = getPrimaryAdminUser();
  if (primaryAdmin) {
    backfillUnassignedHistoryToAdmin(primaryAdmin);
  }
}

if (require.main === module) {
  initializeApp();
  app.listen(PORT, () => {
    console.log('\n══════════════════════════════════════════════════════════════');
    console.log(' 🚀 IVIA LEAD RADAR — CRM MULTIUSUARIO & MOTOR DE PROSPECCIÓN');
    console.log(` 🌐 Escuchando en puerto: ${PORT}`);
    console.log('══════════════════════════════════════════════════════════════\n');
  });
}

module.exports = app;
module.exports.initializeApp = initializeApp;
