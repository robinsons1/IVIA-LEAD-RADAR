const cheerio = require('cheerio');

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

  let cms = 'Código a medida / Otro';
  if (lower.includes('/wp-content/') || lower.includes('/wp-includes/')) cms = 'WordPress';
  else if (lower.includes('static.parastorage.com') || lower.includes('wix-bolt') || lower.includes('wixsite.com')) cms = 'Wix';
  else if (lower.includes('cdn.shopify.com')) cms = 'Shopify';
  else if (lower.includes('webflow.com')) cms = 'Webflow';
  else if (lower.includes('blogger.com') || lower.includes('blogspot.com')) cms = 'Blogger';
  else if (lower.includes('/media/system/js/') || lower.includes('joomla!')) cms = 'Joomla';
  else if (lower.includes('static1.squarespace.com')) cms = 'Squarespace';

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

  const hasMobileViewport = $('meta[name="viewport"]').length > 0;
  const title = ($('title').first().text() || '').trim().slice(0, 120);
  const metaDescription = (
    $('meta[name="description"]').attr('content') || ''
  ).trim().slice(0, 180);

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

module.exports = {
  GENERIC_EMAIL_PROVIDERS,
  IGNORE_EMAIL_PATTERNS,
  extractEmailsFromHtml,
  detectTechAndSignals,
  isRenderedHtmlDespiteServerError
};
