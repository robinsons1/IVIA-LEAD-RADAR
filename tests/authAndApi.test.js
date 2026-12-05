const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const tmpDbPath = path.join(
  os.tmpdir(),
  `ivia-test-api-${process.pid}-${Date.now()}.sqlite`
);
process.env.DB_PATH = tmpDbPath;
process.env.ADMIN_USERNAME = 'admin';
process.env.ADMIN_PASSWORD = 'TestPassword123!';
process.env.ADMIN_FULL_NAME = 'Admin Pruebas';

const app = require('../src/server');
const { getDb } = require('../src/storage/sqlite');
const { upsertLead } = require('../src/storage/db');

describe('API HTTP y flujo multiusuario', () => {
  let server;
  let baseUrl;
  let adminCookie = '';
  let operatorUserId = '';
  let testLeadId = '';

  before(async () => {
    app.initializeApp();
    const db = getDb();
    db.exec('DELETE FROM leads; DELETE FROM audit_logs; DELETE FROM message_templates;');
    db.prepare('DELETE FROM users WHERE username != ?').run('admin');

    const created = upsertLead({
      name: 'Consultorio Dental Test',
      category: 'Clínica dental',
      city: 'Bogotá',
      address: 'Cra. 15 # 85-20, Chapinero, Bogotá',
      phone: '3107776655',
      phoneClean: '3107776655',
      mapsUrl: 'https://www.google.com/maps/place/test!1sTEST_API_1',
      score: 78,
      priority: 'ALTA',
      primaryOpportunity: 'NO_WEBSITE',
      primaryLabel: 'Sin Página Web',
      audit: { urlType: 'NO_WEBSITE' }
    });
    testLeadId = created.lead.id;

    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', resolve);
    });
    const { port } = server.address();
    baseUrl = `http://127.0.0.1:${port}`;
  });

  after(async () => {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    try {
      getDb().close();
    } catch (_) {}
    for (const ext of ['', '-wal', '-shm']) {
      const f = tmpDbPath + ext;
      if (fs.existsSync(f)) fs.unlinkSync(f);
    }
  });

  it('responde health check y protege rutas sin autenticación', async () => {
    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    const healthJson = await healthRes.json();
    assert.equal(healthJson.ok, true);

    const leadsRes = await fetch(`${baseUrl}/api/leads`);
    assert.equal(leadsRes.status, 401);
  });

  it('autentica usuario, registra último ingreso y acceso al CRM', async () => {
    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: baseUrl },
      body: JSON.stringify({ username: 'admin', password: 'TestPassword123!' })
    });
    assert.equal(loginRes.status, 200);
    const setCookie = loginRes.headers.get('set-cookie') || '';
    adminCookie = setCookie.split(';')[0];
    assert.ok(adminCookie.includes('ivia_session='));

    const meRes = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Cookie: adminCookie }
    });
    assert.equal(meRes.status, 200);
    const meJson = await meRes.json();
    assert.equal(meJson.user.username, 'admin');
    assert.ok(meJson.user.lastSeenAt);
  });

  it('crea usuarios y devuelve resumen de actividad por perfil', async () => {
    const createRes = await fetch(`${baseUrl}/api/admin/users`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie, Origin: baseUrl },
      body: JSON.stringify({
        fullName: 'Operador Prueba',
        username: 'operador1',
        password: 'OpPassword123!',
        role: 'operador'
      })
    });
    assert.equal(createRes.status, 201);
    const createdJson = await createRes.json();
    operatorUserId = createdJson.user.id;

    const listRes = await fetch(`${baseUrl}/api/admin/users`, {
      headers: { Cookie: adminCookie }
    });
    assert.equal(listRes.status, 200);
    const listJson = await listRes.json();
    const adminRow = listJson.users.find((u) => u.username === 'admin');
    assert.ok(adminRow.activity);
    assert.ok(adminRow.activity.crmVisits >= 1);
  });

  it('actualiza lead CRM, consulta su actividad y filtra la bitácora admin', async () => {
    const patchRes = await fetch(`${baseUrl}/api/leads/${testLeadId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie, Origin: baseUrl },
      body: JSON.stringify({
        crmStatus: 'contactado',
        notes: 'Contactado en prueba API',
        recordContact: {
          stage: 1,
          channel: 'whatsapp',
          message: 'Hola, buenos días.'
        }
      })
    });
    assert.equal(patchRes.status, 200);

    const actRes = await fetch(`${baseUrl}/api/leads/${testLeadId}/activity`, {
      headers: { Cookie: adminCookie }
    });
    assert.equal(actRes.status, 200);
    const actJson = await actRes.json();
    assert.ok(actJson.logs.some((l) => l.action === 'LEAD_CONTACT_RECORDED'));

    const logsRes = await fetch(
      `${baseUrl}/api/admin/audit-logs?action=LEAD_CONTACT_RECORDED&since=${encodeURIComponent('2020-01-01T00:00:00.000Z')}`,
      { headers: { Cookie: adminCookie } }
    );
    assert.equal(logsRes.status, 200);
    const logsJson = await logsRes.json();
    assert.ok(logsJson.logs.some((l) => l.entityId === testLeadId));
  });

  it('gestiona plantillas personalizadas (crear, listar, editar, eliminar)', async () => {
    const createRes = await fetch(`${baseUrl}/api/templates`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie, Origin: baseUrl },
      body: JSON.stringify({
        title: 'Saludo Dentistas',
        category: 'primer_contacto',
        body: 'Hola {saludo}, vi {negocio} en {zona} ({calificacion})',
        isShared: true
      })
    });
    assert.equal(createRes.status, 201);
    const { template } = await createRes.json();

    const listRes = await fetch(`${baseUrl}/api/templates`, {
      headers: { Cookie: adminCookie }
    });
    const listJson = await listRes.json();
    assert.ok(listJson.templates.some((t) => t.id === template.id));

    const updRes = await fetch(`${baseUrl}/api/templates/${template.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie, Origin: baseUrl },
      body: JSON.stringify({ title: 'Saludo Dentistas V2' })
    });
    assert.equal(updRes.status, 200);

    const delRes = await fetch(`${baseUrl}/api/templates/${template.id}`, {
      method: 'DELETE',
      headers: { Cookie: adminCookie, Origin: baseUrl }
    });
    assert.equal(delRes.status, 200);
    assert.ok(operatorUserId);
  });
});
