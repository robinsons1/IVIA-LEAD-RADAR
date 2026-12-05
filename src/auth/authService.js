const security = require('./security');
const auth = require('../services/authService');
const userAdmin = require('../services/userAdminService');
const userActivity = require('../services/userActivityService');

module.exports = {
  SESSION_COOKIE_NAME: security.SESSION_COOKIE_NAME,
  VALID_ROLES: security.VALID_ROLES,
  getClientIp: security.getClientIp,
  getUserLimits: security.getUserLimits,
  setSessionCookie: security.setSessionCookie,
  clearSessionCookie: security.clearSessionCookie,
  ensureInitialAdmin: userAdmin.ensureInitialAdmin,
  getPrimaryAdminUser: userAdmin.getPrimaryAdminUser,
  listUsers: userAdmin.listUsers,
  createUser: userAdmin.createUser,
  updateUser: userAdmin.updateUser,
  changeOwnPassword: userAdmin.changeOwnPassword,
  authenticateUser: auth.authenticateUser,
  getSessionFromRequest: auth.getSessionFromRequest,
  revokeSessionFromRequest: auth.revokeSessionFromRequest,
  requireAuth: auth.requireAuth,
  requireRole: auth.requireRole,
  touchUserLastSeen: userActivity.touchUserLastSeen,
  recordCrmAccessIfDue: userActivity.recordCrmAccessIfDue,
  listUsersWithActivity: userActivity.listUsersWithActivity
};
