const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { computeStats } = require('../src/domain/leadStats');

describe('leadStats - KPIs CRM', () => {
  it('calcula correctamente métricas de oportunidades, WhatsApp y cambios de auditoría', () => {
    const sample = [
      {
        priority: 'ALTA',
        primaryOpportunity: 'NO_WEBSITE',
        isWhatsappMobile: true,
        crmStatus: 'nuevo',
        lastAuditChange: null,
        hasUnreadAuditChange: false,
        audit: { urlType: 'NO_WEBSITE' }
      },
      {
        priority: 'ALTA',
        primaryOpportunity: 'BROKEN_WEB',
        isWhatsappMobile: false,
        crmStatus: 'contactado',
        lastAuditChange: { kind: 'worsened' },
        hasUnreadAuditChange: true,
        audit: { urlType: 'CUSTOM_DOMAIN', reachable: false, hasValidSsl: false }
      },
      {
        priority: 'MEDIA',
        primaryOpportunity: 'GENERIC_EMAIL',
        isWhatsappMobile: true,
        crmStatus: 'interesado',
        lastAuditChange: null,
        hasUnreadAuditChange: false,
        audit: {
          urlType: 'CUSTOM_DOMAIN',
          reachable: true,
          hasValidSsl: true,
          genericEmails: ['info@gmail.com'],
          corporateEmails: []
        }
      },
      {
        priority: 'BAJA',
        primaryOpportunity: 'SOCIAL_ONLY',
        isWhatsappMobile: false,
        crmStatus: 'nuevo',
        lastAuditChange: null,
        hasUnreadAuditChange: false,
        audit: { urlType: 'SOCIAL_ONLY' }
      }
    ];

    const stats = computeStats(sample);
    assert.equal(stats.total, 4);
    assert.equal(stats.highPriority, 2);
    assert.equal(stats.noWebsite, 1);
    assert.equal(stats.socialOnly, 1);
    assert.equal(stats.brokenOrInsecure, 1);
    assert.equal(stats.genericEmail, 1);
    assert.equal(stats.withWhatsappMobile, 2);
    assert.equal(stats.contacted, 2);
    assert.equal(stats.withAuditChanges, 1);
    assert.equal(stats.unreadAuditChanges, 1);
  });
});
