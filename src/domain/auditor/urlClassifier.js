const { URL } = require('url');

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

function applySocialProfileSignals(baseAudit, hostname, normalizedUrl) {
  const h = String(hostname || '').toLowerCase();
  if (h.includes('instagram.com')) baseAudit.socialLinks.instagram = normalizedUrl;
  if (h.includes('facebook.com') || h.includes('fb.com')) {
    baseAudit.socialLinks.facebook = normalizedUrl;
  }
  if (h.includes('wa.me') || h.includes('whatsapp.com') || h.includes('wa.link')) {
    baseAudit.hasWhatsappWidget = true;
    const numMatch = String(normalizedUrl || '').match(/(?:wa\.me\/|phone=)(\+?\d{10,13})/);
    if (numMatch) baseAudit.whatsappWebNumber = numMatch[1].replace(/\D/g, '');
  }
  baseAudit.cms = `Red Social (${hostname})`;
}

module.exports = {
  SOCIAL_DOMAINS,
  FREE_BUILDER_DOMAINS,
  SHORTENER_DOMAINS,
  classifyWebsiteUrl,
  applySocialProfileSignals
};
