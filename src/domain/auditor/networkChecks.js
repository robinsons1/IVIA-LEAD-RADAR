const dns = require('dns').promises;
const net = require('net');
const { URL } = require('url');
const { isRenderedHtmlDespiteServerError } = require('./htmlSignals');

const MAX_HTML_BYTES = 2 * 1024 * 1024; // 2 MB máx. por respuesta HTML
const MAX_REDIRECTS = 5;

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

module.exports = {
  checkMxRecords,
  isPrivateOrReservedIp,
  assertSafePublicUrl,
  fetchHtmlWithFallback
};
