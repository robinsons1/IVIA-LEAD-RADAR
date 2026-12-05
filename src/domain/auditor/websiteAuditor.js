const cheerio = require('cheerio');
const { URL } = require('url');
const {
  SOCIAL_DOMAINS,
  FREE_BUILDER_DOMAINS,
  SHORTENER_DOMAINS,
  classifyWebsiteUrl,
  applySocialProfileSignals
} = require('./urlClassifier');
const {
  extractEmailsFromHtml,
  detectTechAndSignals,
  isRenderedHtmlDespiteServerError
} = require('./htmlSignals');
const {
  checkMxRecords,
  isPrivateOrReservedIp,
  fetchHtmlWithFallback
} = require('./networkChecks');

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
    applySocialProfileSignals(baseAudit, classification.hostname, classification.normalizedUrl);
    return baseAudit;
  }

  const isShortener = SHORTENER_DOMAINS.some(
    (d) => classification.hostname === d || classification.hostname.endsWith('.' + d)
  );

  const [fetchResult, initialMxResult] = await Promise.all([
    fetchHtmlWithFallback(classification.normalizedUrl),
    classification.type === 'CUSTOM_DOMAIN' && !isShortener
      ? checkMxRecords(classification.rootDomain)
      : isShortener
      ? Promise.resolve({ hasMx: false, mxProvider: 'Enlace acortado' })
      : Promise.resolve({ hasMx: false, mxProvider: 'Subdominio gratuito' })
  ]);

  let mxResult = initialMxResult;

  if (fetchResult.finalUrl && fetchResult.finalUrl !== classification.normalizedUrl) {
    const redirectedClass = classifyWebsiteUrl(fetchResult.finalUrl);
    if (redirectedClass.type === 'SOCIAL_ONLY' || redirectedClass.type === 'FREE_BUILDER') {
      baseAudit.urlType = redirectedClass.type;
      baseAudit.normalizedUrl = redirectedClass.normalizedUrl;
      baseAudit.hostname = redirectedClass.hostname;
      if (redirectedClass.type === 'SOCIAL_ONLY') {
        applySocialProfileSignals(baseAudit, redirectedClass.hostname, redirectedClass.normalizedUrl);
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
  detectTechAndSignals,
  isRenderedHtmlDespiteServerError,
  isPrivateOrReservedIp,
  FREE_BUILDER_DOMAINS,
  SHORTENER_DOMAINS,
  SOCIAL_DOMAINS
};
