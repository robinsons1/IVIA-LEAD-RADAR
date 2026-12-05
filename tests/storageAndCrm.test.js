const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const tmpDbPath = path.join(
  os.tmpdir(),
  `ivia-test-storage-${process.pid}-${Date.now()}.sqlite`
);
process.env.DB_PATH = tmpDbPath;

const { getDb } = require('../src/storage/sqlite');
const {
  normalizeColombianPhone,
  loadLeads,
  saveLeads,
  upsertLead,
  updateLeadCrm,
  computeAuditChange,
  deduplicateStoredLeads
} = require('../src/storage/db');

describe('storage y lógica CRM', () => {
  let db;

  before(() => {
    db = getDb();
    db.exec('DELETE FROM leads; DELETE FROM audit_logs; DELETE FROM users;');
  });

  after(() => {
    try {
      db.close();
    } catch (_) {}
    for (const ext of ['', '-wal', '-shm']) {
      const f = tmpDbPath + ext;
      if (fs.existsSync(f)) fs.unlinkSync(f);
    }
  });

  it('normaliza teléfonos colombianos móviles y fijos', () => {
    const mob = normalizeColombianPhone('+57 310 555 1234');
    assert.equal(mob.isWhatsappMobile, true);
    assert.equal(mob.phoneType, 'mobile');
    assert.equal(mob.e164, '573105551234');

    const land = normalizeColombianPhone('601 234 5678');
    assert.equal(land.isWhatsappMobile, false);
    assert.equal(land.phoneType, 'landline');
    assert.equal(land.e164, '576012345678');

    const empty = normalizeColombianPhone('');
    assert.equal(empty.phoneType, 'none');
  });

  it('inserta, actualiza preservando CRM y consolida sedes por dominio propio', () => {
    const actor = { id: 'u-admin', username: 'admin', fullName: 'Admin' };
    const first = upsertLead(
      {
        name: 'Clínica Sede Norte',
        city: 'Bogotá',
        address: 'Cl. 122 # 15-10',
        phone: '3101112233',
        phoneClean: '3101112233',
        website: 'https://clinicaprueba.com',
        reviewsCount: 30,
        rating: 4.8,
        score: 40,
        mapsUrl: 'https://www.google.com/maps/place/a!1sPLACE_A',
        audit: { urlType: 'CUSTOM_DOMAIN', hostname: 'clinicaprueba.com', reachable: true, hasValidSsl: true }
      },
      { actor }
    );
    assert.equal(first.isNew, true);

    updateLeadCrm(first.lead.id, { crmStatus: 'interesado', notes: 'Hablar el lunes' }, { actor });

    // Segunda sede con el mismo dominio propio pero distinto lugar
    const branch = upsertLead(
      {
        name: 'Clínica Sede Sur',
        city: 'Bogotá',
        address: 'Av. 1 de Mayo # 20-10',
        phone: '3104445566',
        phoneClean: '3104445566',
        website: 'https://www.clinicaprueba.com/sur',
        reviewsCount: 12,
        rating: 4.5,
        score: 38,
        mapsUrl: 'https://www.google.com/maps/place/b!1sPLACE_B',
        audit: { urlType: 'CUSTOM_DOMAIN', hostname: 'clinicaprueba.com', reachable: true, hasValidSsl: true }
      },
      { actor }
    );

    assert.equal(branch.isNew, false);
    assert.equal(branch.mergedBranch, true);
    assert.equal(branch.lead.crmStatus, 'interesado');
    assert.equal(branch.lead.notes, 'Hablar el lunes');
    assert.equal(branch.lead.branches.length, 1);
    assert.equal(loadLeads().length, 1);
  });

  it('registra contacto en updateLeadCrm, agenda seguimiento hábil y escribe en audit_logs', () => {
    const actor = { id: 'u-op', username: 'elias', fullName: 'Elias Suarez' };
    const created = upsertLead(
      {
        name: 'Ferretería El Tornillo',
        city: 'Bogotá',
        phone: '3209998877',
        phoneClean: '3209998877',
        mapsUrl: 'https://www.google.com/maps/place/f!1sPLACE_FERRE',
        score: 80,
        audit: { urlType: 'NO_WEBSITE' }
      },
      { actor }
    );

    const updated = updateLeadCrm(
      created.lead.id,
      {
        recordContact: {
          stage: 1,
          channel: 'whatsapp',
          message: 'Hola, buenos días. Vi su ficha en Maps...'
        }
      },
      { actor, ipAddress: '127.0.0.1' }
    );

    assert.equal(updated.crmStatus, 'contactado');
    assert.equal(updated.followUpCount, 1);
    assert.equal(updated.contactHistory.length, 1);
    assert.match(updated.nextFollowUpAt, /^\d{4}-\d{2}-\d{2}$/);

    const log = db
      .prepare('SELECT action, entity_id FROM audit_logs WHERE entity_id = ? ORDER BY id DESC LIMIT 1')
      .get(created.lead.id);
    assert.equal(log.action, 'LEAD_CONTACT_RECORDED');
  });

  it('detecta cambios de auditoría (worsened / improved)', () => {
    const prev = {
      score: 40,
      primaryOpportunity: 'OPTIMIZED_OR_AUTOMATION',
      primaryLabel: 'Optimizado',
      audit: { urlType: 'CUSTOM_DOMAIN', reachable: true, hasValidSsl: true }
    };
    const broken = {
      score: 85,
      primaryOpportunity: 'BROKEN_WEB',
      primaryLabel: 'Sitio Web Caído',
      audit: { urlType: 'CUSTOM_DOMAIN', reachable: false, hasValidSsl: false }
    };
    const change = computeAuditChange(prev, broken, 'reaudit');
    assert.equal(change.kind, 'worsened');
    assert.equal(change.scoreDelta, 45);
  });

  it('deduplica registros duplicados existentes por dominio propio', () => {
    saveLeads([
      {
        id: 'dup-1',
        name: 'Empresa Alpha',
        website: 'https://alpha.co',
        reviewsCount: 40,
        crmStatus: 'nuevo',
        audit: { urlType: 'CUSTOM_DOMAIN', hostname: 'alpha.co' }
      },
      {
        id: 'dup-2',
        name: 'Empresa Alpha Sede 2',
        website: 'https://alpha.co',
        address: 'Calle 80 # 10-20',
        reviewsCount: 10,
        crmStatus: 'interesado',
        notes: 'Cliente interesado',
        audit: { urlType: 'CUSTOM_DOMAIN', hostname: 'alpha.co' }
      }
    ]);

    const res = deduplicateStoredLeads();
    assert.equal(res.before, 2);
    assert.equal(res.after, 1);
    assert.equal(res.removed, 1);
    const remaining = loadLeads();
    assert.equal(remaining[0].crmStatus, 'interesado');
    assert.equal(remaining[0].notes, 'Cliente interesado');
    assert.equal(remaining[0].branches.length, 1);
  });
});
