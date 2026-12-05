const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const cheerio = require('cheerio');
const {
  classifyWebsiteUrl,
  extractEmailsFromHtml,
  detectTechAndSignals,
  isPrivateOrReservedIp,
  isRenderedHtmlDespiteServerError
} = require('../src/scraper/websiteAuditor');

describe('websiteAuditor - clasificación de URLs', () => {
  it('clasifica correctamente vacío, redes sociales, constructores gratuitos y dominio propio', () => {
    assert.equal(classifyWebsiteUrl('').type, 'NO_WEBSITE');
    assert.equal(classifyWebsiteUrl('   ').type, 'NO_WEBSITE');

    const ig = classifyWebsiteUrl('https://www.instagram.com/minegocio');
    assert.equal(ig.type, 'SOCIAL_ONLY');
    assert.equal(ig.hostname, 'instagram.com');

    const wa = classifyWebsiteUrl('wa.me/573101234567');
    assert.equal(wa.type, 'SOCIAL_ONLY');

    const wix = classifyWebsiteUrl('https://miempresa.wixsite.com/inicio');
    assert.equal(wix.type, 'FREE_BUILDER');

    const custom = classifyWebsiteUrl('www.clinicaejemplo.com.co');
    assert.equal(custom.type, 'CUSTOM_DOMAIN');
    assert.equal(custom.hostname, 'clinicaejemplo.com.co');
    assert.equal(custom.normalizedUrl, 'https://www.clinicaejemplo.com.co/');
  });

  it('desenvuelve redirecciones de Google Maps (/url?q=...)', () => {
    const res = classifyWebsiteUrl('https://www.google.com/url?q=https://ejemplo.com/contacto&sa=D');
    assert.equal(res.type, 'CUSTOM_DOMAIN');
    assert.equal(res.hostname, 'ejemplo.com');
  });
});

describe('websiteAuditor - extracción de correos y soft errors', () => {
  it('extrae correos válidos, separa genéricos de corporativos y filtra falsos positivos', () => {
    const html = `
      <html>
        <body>
          <a href="mailto:gerencia@miempresa.com.co?subject=Hola">Contacto</a>
          <p>Escríbenos a ventas.norte@gmail.com o soporte@miempresa.com.co</p>
          <p>Ignorar noreply@miempresa.com.co, test@example.com, logo@2x.png</p>
          <script>var fake = "interno@yourdomain.com";</script>
        </body>
      </html>
    `;
    const res = extractEmailsFromHtml(html);
    assert.deepEqual(res.corporateEmails.sort(), ['gerencia@miempresa.com.co', 'soporte@miempresa.com.co']);
    assert.deepEqual(res.genericEmails, ['ventas.norte@gmail.com']);
    assert.ok(!res.allEmails.includes('noreply@miempresa.com.co'));
    assert.ok(!res.allEmails.includes('test@example.com'));
    assert.ok(!res.allEmails.includes('interno@yourdomain.com'));
  });

  it('detecta páginas renderizadas aunque respondan HTTP 500', () => {
    const richHtml = `<html><head><title>Clínica Dental</title></head><body>${'Contenido real de servicios odontológicos en Bogotá. '.repeat(350)}</body></html>`;
    assert.equal(isRenderedHtmlDespiteServerError(500, richHtml), true);
    assert.equal(isRenderedHtmlDespiteServerError(500, '<html><body>Internal Server Error</body></html>'), false);
    assert.equal(isRenderedHtmlDespiteServerError(200, richHtml), false);
  });

  it('detecta CMS, viewport móvil, widget WhatsApp y redes sociales', () => {
    const html = `
      <html>
        <head>
          <meta name="viewport" content="width=device-width, initial-scale=1">
          <title>Clínica Prueba</title>
          <link rel="stylesheet" href="/wp-content/themes/demo/style.css">
        </head>
        <body>
          <a href="https://wa.me/573105559988">WhatsApp</a>
          <a href="https://instagram.com/clinicaprueba">IG</a>
        </body>
      </html>
    `;
    const $ = cheerio.load(html);
    const tech = detectTechAndSignals(html, $);
    assert.equal(tech.cms, 'WordPress');
    assert.equal(tech.hasMobileViewport, true);
    assert.equal(tech.hasWhatsappWidget, true);
    assert.equal(tech.whatsappWebNumber, '573105559988');
    assert.equal(tech.socialLinks.instagram, 'https://instagram.com/clinicaprueba');
  });

  it('bloquea IPs privadas o reservadas (protección SSRF)', () => {
    assert.equal(isPrivateOrReservedIp('127.0.0.1'), true);
    assert.equal(isPrivateOrReservedIp('10.0.0.5'), true);
    assert.equal(isPrivateOrReservedIp('192.168.1.10'), true);
    assert.equal(isPrivateOrReservedIp('100.64.0.1'), true);
    assert.equal(isPrivateOrReservedIp('169.254.169.254'), true);
    assert.equal(isPrivateOrReservedIp('::1'), true);
    assert.equal(isPrivateOrReservedIp('8.8.8.8'), false);
  });
});
