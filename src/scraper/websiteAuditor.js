const cheerio = require('cheerio');
const dns = require('dns').promises;
const net = require('net');
const { URL } = require('url');

const MAX_HTML_BYTES = 2 * 1024 * 1024; // 2 MB máx. por respuesta HTML
const MAX_REDIRECTS = 5;

const SOCIAL_DOMAINS = [
  'instagram.com',
  'facebook.com',
  'fb.com',
  'fb.me',
  'linktr.ee',
  'wa.me',
  'api.whatsapp.com',
  'whatsapp.com',
  'tiktok.com',
  'linkedin.com',
  'twitter.com',
  'x.com',
  'youtube.com',
  'beacons.ai',
  'bio.link',
  'taplink.cc',
  'wa.link',
  'doctoralia.co',
  'topdoctors.com.co',
  'paginasamarillas.com.co',
  'agendapro.com',
  'fresha.com',
  'rappi.com.co',
  'civico.com'
];

const FREE_BUILDER_DOMAINS = [
  'wixsite.com',
  'blogspot.com',
  'wordpress.com',
  'weebly.com',
  'jimdofree.com',
  'jimdo.com',
  'webnode.es',
  'webnode.com',
  'webnode.com.co',
  'godaddysites.com',
  'sites.google.com',
  'negocio.site',
  'business.site',
  'my.canva.site',
  'carrd.co',
  'amawebs.com',
  'webnode.page',
  'ueniweb.com',
  'strikingly.com',
  'site123.me',
  'mozello.com',
  'sumupstore.com',
  'mitiendanube.com',
  'empretienda.com'
];

const SHORTENER_DOMAINS = [
  'bit.ly',
  'tinyurl.com',
  'cutt.ly',
  'rb.gy',
  'shorturl.at',
  't.co',
  'goo.gl'
];

const GENERIC_EMAIL_PROVIDERS = [
  'gmail.com',
  'hotmail.com',
  'outlook.com',
  'outlook.es',
  'hotmail.es',
  'yahoo.com',
  'yahoo.es',
  'live.com',
  'icloud.com',
  'msn.com',
  'aol.com'
];

const IGNORE_EMAIL_PATTERNS = [
  /example\.com/i,
  /\.png$/i,
  /\.jpg$/i,
  /\.jpeg$/i,
  /\.webp$/i,
  /\.svg$/i,
  /\.gif$/i,
  /\.css$/i,
  /\.js$/i,
  /sentry\.io/i,
  /wixpress\.com/i,
  /wordpress\.org/i,
  /w3\.org/i,
  /schema\.org/i,
  /tuempresa\.com/i,
  /correo\.com/i,
  /dominio\.com/i,
  /email\.com/i,
  /ejemplo\.com/i,
  /ejemplo\./i,
  /sample\./i,
  /yourdomain/i,
  /suempresa/i,
  /tunegocio/i,
  /noreply@/i,
  /no-reply@/i,
  /u003[ce]/i,
  /^u00[0-9a-f]{2}/i
];

function classifyWebsiteUrl(rawUrl) {
  if (!rawUrl || !String(rawUrl).trim()) {
    return { type: 'NO_WEBSITE', normalizedUrl: '', hostname: '', rootDomain: '' };
  }

  let urlStr = String(rawUrl).trim();
  // Si es una redirección de Google Maps /url?q=...
  if (urlStr.includes('google.com/url?')) {
    try {
      const parsedGoogle = new URL(urlStr);
      const q = parsedGoogle.searchParams.get('q') || parsedGoogle.searchParams.get('url');
      if (q) urlStr = q;
    } catch (_) {}
  }

  if (!/^https?:\/\//i.test(urlStr)) {
    urlStr = 'https://' + urlStr;
  }

  try {
    const parsed = new URL(urlStr);
    const hostname = parsed.hostname.toLowerCase().replace(/^www\./, '');

    const isSocial = SOCIAL_DOMAINS.some(
      (d) => hostname === d || hostname.endsWith('.' + d)
    );
    if (isSocial) {
      return {
        type: 'SOCIAL_ONLY',
        normalizedUrl: parsed.href,
        hostname,
        rootDomain: hostname
      };
    }

    const isFreeBuilder = FREE_BUILDER_DOMAINS.some(
      (d) => hostname === d || hostname.endsWith('.' + d)
    );
    if (isFreeBuilder) {
      return {
        type: 'FREE_BUILDER',
        normalizedUrl: parsed.href,
        hostname,
        rootDomain: hostname
      };
    }

    return {
      type: 'CUSTOM_DOMAIN',
      normalizedUrl: parsed.href,
      hostname,
      rootDomain: hostname
    };
  } catch (_) {
    return { type: 'INVALID_URL', normalizedUrl: rawUrl, hostname: '', rootDomain: '' };
  }
}

function extractEmailsFromHtml(html, $ = null) {
  const found = new Set();
  const $doc = $ || (html ? cheerio.load(html) : null);
  let textToScan = html || '';

  if ($doc) {
    $doc('a[href^="mailto:"]').each((_, el) => {
      const href = $doc(el).attr('href') || '';
      const mail = href.replace(/^mailto:/i, '').split('?')[0].trim().toLowerCase();
      if (mail && mail.includes('@')) found.add(mail);
    });

    const rawHtml = html || $doc.html() || '';
    if (rawHtml) {
      const $clean = cheerio.load(rawHtml);
      $clean('script, style, noscript, svg').remove();
      const hrefText = [];
      $clean('a[href]').each((_, el) => {
        hrefText.push($clean(el).attr('href') || '');
      });
      textToScan = `${$clean.root().text()} ${hrefText.join(' ')}`;
    }
  }

  const emailRegex = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,10}/g;
  const matches = textToScan.match(emailRegex) || [];
  for (const raw of matches) {
    const clean = raw.trim().toLowerCase().replace(/[.,;:)>\]]+$/, '');
    if (clean.length > 6 && clean.length < 75) {
      found.add(clean);
    }
  }

  const validEmails = [...found].filter((email) => {
    return !IGNORE_EMAIL_PATTERNS.some((re) => re.test(email));
  });

  const genericEmails = [];
  const corporateEmails = [];

  for (const email of validEmails) {
    const domain = email.split('@')[1] || '';
    if (GENERIC_EMAIL_PROVIDERS.includes(domain)) {
      genericEmails.push(email);
    } else {
      corporateEmails.push(email);
    }
  }

  return {
    allEmails: validEmails.slice(0, 6),
    genericEmails: genericEmails.slice(0, 4),
    corporateEmails: corporateEmails.slice(0, 4)
  };
}

function detectTechAndSignals(html, $) {
  const lower = (html || '').toLowerCase();

  // Detectar CMS / Plataforma con firmas exactas
  let cms = 'Código a medida / Otro';
  if (lower.includes('/wp-content/') || lower.includes('/wp-includes/')) cms = 'WordPress';
  else if (lower.includes('static.parastorage.com') || lower.includes('wix-bolt') || lower.includes('wixsite.com')) cms = 'Wix';
  else if (lower.includes('cdn.shopify.com')) cms = 'Shopify';
  else if (lower.includes('webflow.com')) cms = 'Webflow';
  else if (lower.includes('blogger.com') || lower.includes('blogspot.com')) cms = 'Blogger';
  else if (lower.includes('/media/system/js/') || lower.includes('joomla!')) cms = 'Joomla';
  else if (lower.includes('static1.squarespace.com')) cms = 'Squarespace';

  // Detectar WhatsApp en la web
  let hasWhatsappWidget = false;
  let whatsappWebNumber = '';

  const waLinks = [];
  $('a[href]').each((_, el) => {
    const href = ($(el).attr('href') || '').trim();
    if (
      href.includes('wa.me/') ||
      href.includes('wa.link/') ||
      href.includes('api.whatsapp.com') ||
      href.includes('whatsapp://') ||
      href.includes('web.whatsapp.com')
    ) {
      hasWhatsappWidget = true;
      waLinks.push(href);
    }
  });

  const waPluginMarkers = [
    'joinchat',
    'ht-ctc',
    'qlwapp',
    'floating-wpp',
    'whatsapp-widget',
    'whatsapp-button',
    'whatsapp-float',
    'wa-chat-box',
    'chaty-widget',
    'getbutton.io',
    'callbell'
  ];

  if (
    !hasWhatsappWidget &&
    (lower.includes('wa.me/') ||
      lower.includes('wa.link/') ||
      lower.includes('api.whatsapp.com/send') ||
      waPluginMarkers.some((marker) => lower.includes(marker)))
  ) {
    hasWhatsappWidget = true;
  }

  for (const link of waLinks) {
    const numMatch = link.match(/(?:wa\.me\/|phone=)(\+?\d{10,13})/);
    if (numMatch) {
      whatsappWebNumber = numMatch[1].replace(/\D/g, '');
      break;
    }
  }

  // Detectar adaptación móvil (meta viewport)
  const hasMobileViewport = $('meta[name="viewport"]').length > 0;
  const title = ($('title').first().text() || '').trim().slice(0, 120);
  const metaDescription = (
    $('meta[name="description"]').attr('content') || ''
  ).trim().slice(0, 180);

  // Extraer redes sociales desde la página
  const socialLinks = {};
  $('a[href]').each((_, el) => {
    const href = ($(el).attr('href') || '').trim();
    if (href.includes('instagram.com/') && !socialLinks.instagram) {
      socialLinks.instagram = href;
    } else if ((href.includes('facebook.com/') || href.includes('fb.com/')) && !socialLinks.facebook) {
      socialLinks.facebook = href;
    } else if (href.includes('linkedin.com/') && !socialLinks.linkedin) {
      socialLinks.linkedin = href;
    } else if (href.includes('tiktok.com/') && !socialLinks.tiktok) {
      socialLinks.tiktok = href;
    }
  });

  return {
    cms,
    hasWhatsappWidget,
    whatsappWebNumber,
    hasMobileViewport,
    title,
    metaDescription,
    socialLinks
  };
}

async function checkMxRecords(domain) {
  if (!domain) return { hasMx: false, mxProvider: 'Sin dominio' };
  try {
    const records = await Promise.race([
      dns.resolveMx(domain),
      new Promise((_, reject) => setTimeout(() => reject(new Error('DNS timeout')), 3500))
    ]);
    if (!records || records.length === 0) {
      return { hasMx: false, mxProvider: 'Sin servidor de correo (MX vacío)' };
    }
    const exchanges = records.map((r) => (r.exchange || '').toLowerCase()).join(' ');
    let mxProvider = 'Servidor de correo activo';
    if (exchanges.includes('google.com') || exchanges.includes('googlemail.com')) {
      mxProvider = 'Google Workspace';
    } else if (exchanges.includes('outlook.com') || exchanges.includes('protection.outlook.com')) {
      mxProvider = 'Microsoft 365';
    } else if (exchanges.includes('zoho.com')) {
      mxProvider = 'Zoho Mail';
    } else if (exchanges.includes('secureserver.net')) {
      mxProvider = 'GoDaddy Mail';
    } else if (exchanges.includes('hostinger')) {
      mxProvider = 'Hostinger Mail';
    }
    return { hasMx: true, mxProvider };
  } catch (_) {
    return { hasMx: false, mxProvider: 'Sin correo corporativo configurado' };
  }
}

function isRenderedHtmlDespiteServerError(status, html) {
  if (status !== 500 || typeof html !== 'string' || html.length < 15000) {
    return false;
  }
  const lower = html.toLowerCase();
  if (!lower.includes('</body>') || !lower.includes('</html>')) {
    return false;
  }
  try {
    const $ = cheerio.load(html);
    const title = ($('title').first().text() || '').trim();
    if (!title) return false;
    if (
      /^(?:500|404|403|error|internal server error|not found|just a moment|attention required|access denied|service unavailable)\b/i.test(
        title
      ) ||
      /internal server error|error crítico|critical error|account suspended|sitio suspendido|en mantenimiento/i.test(
        title
      )
    ) {
      return false;
    }

    $('script, style, noscript, svg').remove();
    const visibleText = ($('body').text() || '').replace(/\s+/g, ' ').trim();
    if (visibleText.length < 300) return false;
    if (
      /there has been a critical error on this website|ha habido un error crítico en esta web|fatal error:|parse error:|500 internal server error|error establishing a database connection|error al establecer una conexión con la base de datos/i.test(
        visibleText
      )
    ) {
      return false;
    }
    return true;
  } catch (_) {
    return false;
  }
}

function isPrivateOrReservedIp(rawIp) {
  let ip = String(rawIp || '').trim().toLowerCase();
  if (!ip) return true;
  if (ip.startsWith('::ffff:')) {
    ip = ip.slice(7);
  }
  const zoneIdx = ip.indexOf('%');
  if (zoneIdx >= 0) ip = ip.slice(0, zoneIdx);

  const version = net.isIP(ip);
  if (version === 4) {
    const parts = ip.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
      return true;
    }
    const [a, b] = parts;
    if (a === 0) return true; // 0.0.0.0/8
    if (a === 10) return true; // 10.0.0.0/8
    if (a === 127) return true; // 127.0.0.0/8
    if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
    if (a === 192 && b === 168) return true; // 192.168.0.0/16
    if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT / Tailscale
    if (a === 192 && b === 0 && parts[2] === 0) return true; // 192.0.0.0/24
    if (a === 192 && b === 0 && parts[2] === 2) return true; // TEST-NET-1
    if (a === 198 && (b === 18 || b === 19)) return true; // Benchmarking
    if (a >= 224) return true; // Multicast & reserved
    return false;
  }

  if (version === 6) {
    if (ip === '::' || ip === '::1') return true;
    if (ip.startsWith('fc') || ip.startsWith('fd')) return true; // ULA fc00::/7
    if (ip.startsWith('fe8') || ip.startsWith('fe9') || ip.startsWith('fea') || ip.startsWith('feb')) {
      return true; // fe80::/10 link-local
    }
    if (ip.startsWith('ff')) return true; // Multicast
    return false;
  }

  return true;
}

async function assertSafePublicUrl(rawUrl) {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Protocolo de URL no permitido');
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.ts.net')
  ) {
    throw new Error('Destino interno bloqueado por seguridad');
  }

  if (net.isIP(host)) {
    if (isPrivateOrReservedIp(host)) {
      throw new Error('IP privada o interna bloqueada por seguridad');
    }
    return parsed.href;
  }

  const resolved = await Promise.race([
    dns.lookup(host, { all: true }),
    new Promise((_, reject) => setTimeout(() => reject(new Error('DNS lookup timeout')), 3500))
  ]);

  if (!Array.isArray(resolved) || resolved.length === 0) {
    throw new Error('No se pudo resolver el dominio');
  }
  for (const rec of resolved) {
    if (isPrivateOrReservedIp(rec.address)) {
      throw new Error('El dominio resuelve a una IP privada o interna bloqueada');
    }
  }
  return parsed.href;
}

async function readLimitedText(res, maxBytes = MAX_HTML_BYTES) {
  if (!res.body || typeof res.body.getReader !== 'function') {
    const txt = await res.text();
    return txt.length > maxBytes ? txt.slice(0, maxBytes) : txt;
  }
  const reader = res.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        const remaining = maxBytes - total;
        if (remaining <= 0) {
          await reader.cancel().catch(() => {});
          break;
        }
        if (value.byteLength > remaining) {
          chunks.push(Buffer.from(value.buffer, value.byteOffset, remaining));
          total += remaining;
          await reader.cancel().catch(() => {});
          break;
        }
        chunks.push(Buffer.from(value));
        total += value.byteLength;
      }
    }
  } finally {
    try {
      reader.releaseLock();
    } catch (_) {}
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function fetchHtmlWithFallback(targetUrl, timeoutMs = 9500) {
  const startTime = Date.now();
  const browserHeaders = {
    'User-Agent':
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    'Accept-Language': 'es-CO,es;q=0.9,en;q=0.8'
  };
  const directClientHeaders = {
    'User-Agent': 'IVIALeadAuditor/1.0',
    Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    'Accept-Language': 'es-CO,es;q=0.9,en;q=0.8'
  };

  async function attemptFetch(url, ms, reqHeaders = browserHeaders) {
    let currentUrl = await assertSafePublicUrl(url);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), ms);
    try {
      for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
        const res = await fetch(currentUrl, {
          method: 'GET',
          headers: reqHeaders,
          redirect: 'manual',
          signal: controller.signal
        });

        if (res.status >= 300 && res.status < 400) {
          const loc = res.headers.get('location');
          if (!loc) {
            return {
              status: res.status,
              finalUrl: currentUrl,
              html: '',
              loadTimeMs: Date.now() - startTime
            };
          }
          if (hop === MAX_REDIRECTS) {
            throw new Error('Demasiadas redirecciones');
          }
          try {
            await res.body?.cancel?.();
          } catch (_) {}
          const nextUrl = new URL(loc, currentUrl).href;
          currentUrl = await assertSafePublicUrl(nextUrl);
          continue;
        }

        const html = await readLimitedText(res, MAX_HTML_BYTES);
        return {
          status: res.status,
          finalUrl: res.url || currentUrl,
          html,
          loadTimeMs: Date.now() - startTime
        };
      }
      throw new Error('Demasiadas redirecciones');
    } finally {
      clearTimeout(timer);
    }
  }

  function shouldRetryWithDirectClient(attempt) {
    if (!attempt) return false;
    if (attempt.error) {
      const code = attempt.error?.cause?.code || attempt.error?.code || '';
      const msg = String(attempt.error?.cause?.message || attempt.error?.message || '').toLowerCase();
      if (
        ['UND_ERR_SOCKET', 'ECONNRESET', 'EPIPE', 'ERR_SOCKET_CLOSED'].includes(code) ||
        msg.includes('other side closed') ||
        msg.includes('socket hang up')
      ) {
        return true;
      }
    }
    if (typeof attempt.status === 'number') {
      return [403, 406, 429, 503].includes(attempt.status);
    }
    return false;
  }

  async function fetchWithHeaderFallback(url, ms) {
    let firstAttempt;
    try {
      firstAttempt = await attemptFetch(url, ms, browserHeaders);
    } catch (err) {
      firstAttempt = { error: err };
    }

    if (typeof firstAttempt.status === 'number' && firstAttempt.status < 400) {
      return firstAttempt;
    }

    if (shouldRetryWithDirectClient(firstAttempt)) {
      try {
        const retryAttempt = await attemptFetch(url, Math.min(ms, 7500), directClientHeaders);
        if (retryAttempt.status < 400) {
          return retryAttempt;
        }
        if (typeof firstAttempt.status !== 'number' && typeof retryAttempt.status === 'number') {
          return retryAttempt;
        }
      } catch (_) {}
    }

    return firstAttempt;
  }

  const primaryHttpsUrl = targetUrl.replace(/^http:\/\//i, 'https://');
  const httpFallbackUrl = targetUrl.replace(/^https:\/\//i, 'http://');

  const httpsAttempt = await fetchWithHeaderFallback(primaryHttpsUrl, timeoutMs);
  if (httpsAttempt && typeof httpsAttempt.status === 'number') {
    const hasValidSsl = httpsAttempt.finalUrl.toLowerCase().startsWith('https://');
    if (httpsAttempt.status < 400) {
      return {
        reachable: true,
        statusCode: httpsAttempt.status,
        loadTimeMs: httpsAttempt.loadTimeMs,
        finalUrl: httpsAttempt.finalUrl,
        hasValidSsl,
        html: httpsAttempt.html,
        softErrorWarning: null,
        error: hasValidSsl ? null : 'Sin certificado SSL válido (Redirige a HTTP)'
      };
    }
    if (isRenderedHtmlDespiteServerError(httpsAttempt.status, httpsAttempt.html)) {
      return {
        reachable: true,
        statusCode: httpsAttempt.status,
        loadTimeMs: httpsAttempt.loadTimeMs,
        finalUrl: httpsAttempt.finalUrl,
        hasValidSsl,
        html: httpsAttempt.html,
        softErrorWarning: 'Responde HTTP 500 interno (sí carga en navegador)',
        error: hasValidSsl ? null : 'Sin certificado SSL válido (Redirige a HTTP)'
      };
    }
  }

  // Si HTTPS falló (error de certificado/puerto 443) o devolvió >= 400, probamos con HTTP
  const httpRes = await fetchWithHeaderFallback(httpFallbackUrl, 7000);
  if (httpRes && typeof httpRes.status === 'number') {
    const redirectedToHttps = httpRes.finalUrl.toLowerCase().startsWith('https://');
    if (httpRes.status < 400) {
      return {
        reachable: true,
        statusCode: httpRes.status,
        loadTimeMs: Date.now() - startTime,
        finalUrl: httpRes.finalUrl,
        hasValidSsl: redirectedToHttps,
        html: httpRes.html,
        softErrorWarning: null,
        error: redirectedToHttps ? null : 'Sin certificado SSL válido (Solo HTTP)'
      };
    }
    if (isRenderedHtmlDespiteServerError(httpRes.status, httpRes.html)) {
      return {
        reachable: true,
        statusCode: httpRes.status,
        loadTimeMs: Date.now() - startTime,
        finalUrl: httpRes.finalUrl,
        hasValidSsl: redirectedToHttps,
        html: httpRes.html,
        softErrorWarning: 'Responde HTTP 500 interno (sí carga en navegador)',
        error: redirectedToHttps ? null : 'Sin certificado SSL válido (Solo HTTP)'
      };
    }
  }

  if (httpsAttempt && typeof httpsAttempt.status === 'number') {
    return {
      reachable: false,
      statusCode: httpsAttempt.status,
      loadTimeMs: httpsAttempt.loadTimeMs,
      finalUrl: httpsAttempt.finalUrl,
      hasValidSsl: httpsAttempt.finalUrl.toLowerCase().startsWith('https://'),
      html: httpsAttempt.html || '',
      softErrorWarning: null,
      error: `HTTP ${httpsAttempt.status}`
    };
  }

  const err = httpsAttempt?.error;
  return {
    reachable: false,
    statusCode: 0,
    loadTimeMs: Date.now() - startTime,
    finalUrl: targetUrl,
    hasValidSsl: false,
    html: '',
    softErrorWarning: null,
    error: err?.cause?.code || err?.message || 'Sitio caído o dominio vencido'
  };
}

/**
 * Audita de forma integral la presencia digital de un prospecto
 */
async function auditBusinessWebsite(rawUrl) {
  const classification = classifyWebsiteUrl(rawUrl);

  const baseAudit = {
    urlType: classification.type, // NO_WEBSITE | SOCIAL_ONLY | FREE_BUILDER | CUSTOM_DOMAIN | INVALID_URL
    normalizedUrl: classification.normalizedUrl,
    hostname: classification.hostname,
    reachable: false,
    statusCode: 0,
    hasValidSsl: false,
    loadTimeMs: 0,
    isSlow: false,
    hasMobileViewport: false,
    hasWhatsappWidget: false,
    whatsappWebNumber: '',
    cms: 'Ninguno',
    allEmails: [],
    genericEmails: [],
    corporateEmails: [],
    hasMxRecords: false,
    mxProvider: 'No aplica',
    socialLinks: {},
    softErrorWarning: null,
    error: null
  };

  if (classification.type === 'NO_WEBSITE') {
    return baseAudit;
  }

  if (classification.type === 'SOCIAL_ONLY') {
    const h = classification.hostname;
    if (h.includes('instagram.com')) baseAudit.socialLinks.instagram = classification.normalizedUrl;
    if (h.includes('facebook.com') || h.includes('fb.com'))
      baseAudit.socialLinks.facebook = classification.normalizedUrl;
    if (h.includes('wa.me') || h.includes('whatsapp.com') || h.includes('wa.link')) {
      baseAudit.hasWhatsappWidget = true;
      const numMatch = classification.normalizedUrl.match(/(?:wa\.me\/|phone=)(\+?\d{10,13})/);
      if (numMatch) baseAudit.whatsappWebNumber = numMatch[1].replace(/\D/g, '');
    }
    baseAudit.cms = `Red Social (${classification.hostname})`;
    return baseAudit;
  }

  const isShortener = SHORTENER_DOMAINS.some(
    (d) => classification.hostname === d || classification.hostname.endsWith('.' + d)
  );

  // Verificar MX y descargar HTML en paralelo
  const [fetchResult, initialMxResult] = await Promise.all([
    fetchHtmlWithFallback(classification.normalizedUrl),
    classification.type === 'CUSTOM_DOMAIN' && !isShortener
      ? checkMxRecords(classification.rootDomain)
      : isShortener
      ? Promise.resolve({ hasMx: false, mxProvider: 'Enlace acortado' })
      : Promise.resolve({ hasMx: false, mxProvider: 'Subdominio gratuito' })
  ]);

  let mxResult = initialMxResult;

  // Si era un acortador (bit.ly, etc.) y redirigió a WhatsApp/Instagram/Directorio/Dominio real, reclasificar
  if (fetchResult.finalUrl && fetchResult.finalUrl !== classification.normalizedUrl) {
    const redirectedClass = classifyWebsiteUrl(fetchResult.finalUrl);
    if (redirectedClass.type === 'SOCIAL_ONLY' || redirectedClass.type === 'FREE_BUILDER') {
      baseAudit.urlType = redirectedClass.type;
      baseAudit.normalizedUrl = redirectedClass.normalizedUrl;
      baseAudit.hostname = redirectedClass.hostname;
      if (redirectedClass.type === 'SOCIAL_ONLY') {
        const rh = redirectedClass.hostname;
        if (rh.includes('instagram.com')) baseAudit.socialLinks.instagram = redirectedClass.normalizedUrl;
        if (rh.includes('facebook.com') || rh.includes('fb.com'))
          baseAudit.socialLinks.facebook = redirectedClass.normalizedUrl;
        if (rh.includes('wa.me') || rh.includes('whatsapp.com') || rh.includes('wa.link')) {
          baseAudit.hasWhatsappWidget = true;
          const numMatch = redirectedClass.normalizedUrl.match(/(?:wa\.me\/|phone=)(\+?\d{10,13})/);
          if (numMatch) baseAudit.whatsappWebNumber = numMatch[1].replace(/\D/g, '');
        }
        baseAudit.cms = `Red Social (${redirectedClass.hostname})`;
        return baseAudit;
      }
    } else if (isShortener && redirectedClass.type === 'CUSTOM_DOMAIN') {
      baseAudit.normalizedUrl = redirectedClass.normalizedUrl;
      baseAudit.hostname = redirectedClass.hostname;
      mxResult = await checkMxRecords(redirectedClass.rootDomain);
    }
  }

  baseAudit.reachable = fetchResult.reachable;
  baseAudit.statusCode = fetchResult.statusCode;
  baseAudit.hasValidSsl = fetchResult.hasValidSsl;
  baseAudit.loadTimeMs = fetchResult.loadTimeMs;
  baseAudit.isSlow = fetchResult.loadTimeMs > 4000;
  baseAudit.softErrorWarning = fetchResult.softErrorWarning || null;
  baseAudit.error = fetchResult.error;
  baseAudit.hasMxRecords = mxResult.hasMx;
  baseAudit.mxProvider = mxResult.mxProvider;

  if (
    baseAudit.urlType === 'CUSTOM_DOMAIN' &&
    fetchResult.reachable &&
    fetchResult.hasValidSsl &&
    fetchResult.finalUrl &&
    fetchResult.finalUrl.toLowerCase().startsWith('https://')
  ) {
    baseAudit.normalizedUrl = fetchResult.finalUrl;
  }

  if (!fetchResult.html) {
    return baseAudit;
  }

  const $ = cheerio.load(fetchResult.html);
  const emailsHome = extractEmailsFromHtml(fetchResult.html, $);
  const tech = detectTechAndSignals(fetchResult.html, $);

  let allEmails = [...emailsHome.allEmails];
  let genericEmails = [...emailsHome.genericEmails];
  let corporateEmails = [...emailsHome.corporateEmails];

  // Si no se hallaron correos en el home, buscar enlace de /contacto rápido
  if (allEmails.length === 0 && fetchResult.reachable) {
    let contactUrl = null;
    $('a[href]').each((_, el) => {
      const href = ($(el).attr('href') || '').trim();
      if (/contact|contacto|nosotros|quienes-somos/i.test(href) && !contactUrl) {
        try {
          const resolved = new URL(href, fetchResult.finalUrl);
          if (resolved.hostname === new URL(fetchResult.finalUrl).hostname) {
            contactUrl = resolved.href;
          }
        } catch (_) {}
      }
    });

    if (contactUrl) {
      const contactRes = await fetchHtmlWithFallback(contactUrl, 5000);
      if (contactRes.html) {
        const $c = cheerio.load(contactRes.html);
        const contactEmails = extractEmailsFromHtml(contactRes.html, $c);
        allEmails = [...new Set([...allEmails, ...contactEmails.allEmails])];
        genericEmails = [...new Set([...genericEmails, ...contactEmails.genericEmails])];
        corporateEmails = [...new Set([...corporateEmails, ...contactEmails.corporateEmails])];
      }
    }
  }

  return {
    ...baseAudit,
    cms: tech.cms,
    hasWhatsappWidget: tech.hasWhatsappWidget,
    whatsappWebNumber: tech.whatsappWebNumber,
    hasMobileViewport: tech.hasMobileViewport,
    title: tech.title,
    metaDescription: tech.metaDescription,
    socialLinks: tech.socialLinks,
    allEmails,
    genericEmails,
    corporateEmails
  };
}

module.exports = {
  classifyWebsiteUrl,
  auditBusinessWebsite,
  extractEmailsFromHtml,
  isRenderedHtmlDespiteServerError,
  FREE_BUILDER_DOMAINS,
  SHORTENER_DOMAINS,
  SOCIAL_DOMAINS
};
