const {
  getColombiaTodayStr,
  nextBusinessDay,
  isBusinessDay
} = require('../../public/js/colombiaCalendar');

function computeStats(leads) {
  const today = getColombiaTodayStr();
  const todayIsBiz = isBusinessDay(today);
  const nextBiz = nextBusinessDay(today, true);
  const activeFollowUpLeads = leads.filter(
    (l) =>
      l.nextFollowUpAt &&
      ['contactado', 'interesado', 'propuesta'].includes(l.crmStatus)
  );
  return {
    total: leads.length,
    highPriority: leads.filter((l) => l.priority === 'ALTA').length,
    dueFollowUp: todayIsBiz
      ? activeFollowUpLeads.filter((l) => nextBusinessDay(l.nextFollowUpAt, true) <= today).length
      : 0,
    nextBusinessDayFollowUp: !todayIsBiz
      ? activeFollowUpLeads.filter((l) => nextBusinessDay(l.nextFollowUpAt, true) <= nextBiz).length
      : 0,
    noWebsite: leads.filter((l) => l.primaryOpportunity === 'NO_WEBSITE').length,
    socialOnly: leads.filter((l) => l.primaryOpportunity === 'SOCIAL_ONLY').length,
    brokenOrInsecure: leads.filter(
      (l) =>
        l.primaryOpportunity === 'BROKEN_WEB' ||
        l.primaryOpportunity === 'NO_SSL' ||
        (l.audit &&
          (l.audit.urlType === 'CUSTOM_DOMAIN' || l.audit.urlType === 'FREE_BUILDER') &&
          (!l.audit.reachable || !l.audit.hasValidSsl))
    ).length,
    genericEmail: leads.filter(
      (l) =>
        l.primaryOpportunity === 'GENERIC_EMAIL' ||
        ((l.audit?.genericEmails?.length || 0) > 0 &&
          (l.audit?.corporateEmails?.length || 0) === 0)
    ).length,
    withWhatsappMobile: leads.filter((l) => l.isWhatsappMobile).length,
    contacted: leads.filter((l) => l.crmStatus && l.crmStatus !== 'nuevo').length,
    withAuditChanges: leads.filter((l) => Boolean(l.lastAuditChange)).length,
    unreadAuditChanges: leads.filter((l) => Boolean(l.hasUnreadAuditChange)).length
  };
}

module.exports = {
  computeStats
};
