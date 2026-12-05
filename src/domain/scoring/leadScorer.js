const { normalizeColombianPhone } = require('../phone');
const {
  cleanBusinessName,
  cleanZone,
  extractLocalZone,
  getGreetingByHour
} = require('./businessNormalizer');
const { analyzeMapsProfile, analyzeSectorContext } = require('./mapsProfiler');
const { buildColdOutreachTemplates } = require('./pitchBuilder');

const SCORER_VERSION = 'ivia-v4-email-plans-2026';

function evaluateDigitalPain(audit) {
  let score = 0;
  const painTags = [];
  const opportunities = [];
  let primaryOpportunity = 'OPTIMIZED_OR_AUTOMATION';
  let primaryLabel = 'Automatización / Sistemas a Medida';
  let recommendedPlan = 'Sistemas a la Medida / Automatización IVIA';

  if (!audit || audit.urlType === 'NO_WEBSITE') {
    score += 58;
    primaryOpportunity = 'NO_WEBSITE';
    primaryLabel = 'Sin Página Web';
    recommendedPlan = 'Plan Básico ($89.000/mes) o Pro Empresa ($149.000/mes)';
    painTags.push('Sin Sitio Web', 'Sin Dominio Propio');
    opportunities.push('Crear sitio web profesional + dominio propio + correo corporativo');
    return { score, painTags, opportunities, primaryOpportunity, primaryLabel, recommendedPlan };
  }

  if (audit.urlType === 'SOCIAL_ONLY') {
    score += 50;
    primaryOpportunity = 'SOCIAL_ONLY';
    primaryLabel = `Solo Redes (${audit.hostname})`;
    recommendedPlan = 'Plan Pro Empresa ($149.000/mes) · Web + Dominio + 3 Correos';
    painTags.push(`Solo usa ${audit.hostname}`, 'Sin Dominio Corporativo');
    opportunities.push('Pasar de depender solo de redes sociales a tener portal oficial en Google');
    return { score, painTags, opportunities, primaryOpportunity, primaryLabel, recommendedPlan };
  }

  if (audit.urlType !== 'INVALID_URL' && !audit.reachable) {
    score += 52;
    primaryOpportunity = 'BROKEN_WEB';
    primaryLabel = 'Sitio Web Caído / Error';
    recommendedPlan = 'Rescate Web Urgente — Plan Pro Empresa ($149.000/mes)';
    painTags.push(`Web Caída (${audit.error || 'Error'})`);
    if (audit.urlType === 'FREE_BUILDER') {
      painTags.push('Subdominio Gratuito Caído');
    }
    opportunities.push('Su enlace en Google Maps está roto o vencido: pérdida directa de clientes');
    return { score, painTags, opportunities, primaryOpportunity, primaryLabel, recommendedPlan };
  }

  if (audit.urlType === 'FREE_BUILDER') {
    score += 42;
    primaryOpportunity = 'FREE_BUILDER';
    primaryLabel = `Web Gratuita (${audit.hostname})`;
    recommendedPlan = 'Plan Básico ($89.000/mes) o Pro Empresa ($149.000/mes)';
    painTags.push('Dominio Gratuito');
    opportunities.push('Migrar de plataforma gratuita a dominio corporativo propio con SSL');
    return { score, painTags, opportunities, primaryOpportunity, primaryLabel, recommendedPlan };
  }

  if (audit.softErrorWarning) {
    painTags.push('Error HTTP 500 interno (SEO)');
    opportunities.push('Corregir código HTTP 500 interno que afecta el SEO en Google aunque la página sí carga');
  }

  if (!audit.hasValidSsl) {
    score += 36;
    primaryOpportunity = 'NO_SSL';
    primaryLabel = 'Sitio Inseguro (Sin SSL)';
    recommendedPlan = 'Plan Pro Empresa ($149.000/mes) con Blindaje SSL Cloudflare';
    painTags.push('Sin Certificado SSL (No Seguro)');
    opportunities.push('El navegador alerta "Sitio No Seguro" a sus visitantes');
  }

  const hasCorporateEmail = (audit.corporateEmails || []).length > 0;
  const hasGenericEmail = (audit.genericEmails || []).length > 0;

  if (hasGenericEmail && !hasCorporateEmail) {
    if (!audit.hasMxRecords) {
      score += 48;
      if (primaryOpportunity === 'OPTIMIZED_OR_AUTOMATION') {
        primaryOpportunity = 'GENERIC_EMAIL';
        primaryLabel = 'Sin Correo Corporativo (Usa @gmail)';
        recommendedPlan = 'Correo Corporativo IVIA (Profesional $39.000/mes · Empresa $69.000/mes · Arranque $180.000 único)';
      }
      painTags.push(`Solo usa ${audit.genericEmails[0]}`);
    } else {
      score += 40;
      if (primaryOpportunity === 'OPTIMIZED_OR_AUTOMATION') {
        primaryOpportunity = 'GENERIC_EMAIL';
        primaryLabel = 'Usa Correo Genérico (@gmail)';
        recommendedPlan = 'Correo Corporativo IVIA (Profesional $39.000/mes · Empresa $69.000/mes · Arranque $180.000 único)';
      }
      painTags.push(`Publica ${audit.genericEmails[0]}`);
    }
    opportunities.push('Reemplazar correo genérico por buzones corporativos (@suempresa.com)');
  } else if (!hasGenericEmail && !hasCorporateEmail && !audit.hasMxRecords) {
    score += 44;
    if (primaryOpportunity === 'OPTIMIZED_OR_AUTOMATION') {
      primaryOpportunity = 'GENERIC_EMAIL';
      primaryLabel = 'Sin Correo Corporativo (Sin MX)';
      recommendedPlan = 'Correo Corporativo IVIA (Profesional $39.000/mes · Empresa $69.000/mes · Arranque $180.000 único)';
    }
    painTags.push('Sin Correo Corporativo (MX)');
    opportunities.push('Configurar buzones de correo empresarial con SPF/DKIM');
  }

  if (!audit.hasMobileViewport) {
    score += 12;
    if (primaryOpportunity === 'OPTIMIZED_OR_AUTOMATION') {
      primaryOpportunity = 'SUBOPTIMAL_WEB';
      primaryLabel = 'No Adaptable a Celular';
      recommendedPlan = 'Modernización Móvil — Plan Pro Empresa ($149.000/mes)';
    }
    painTags.push('Diseño No Móvil');
    opportunities.push('Optimizar experiencia para celulares');
  }

  if (audit.isSlow) {
    score += 8;
    painTags.push(`Carga Lenta (${(audit.loadTimeMs / 1000).toFixed(1)}s)`);
    opportunities.push('Acelerar carga en servidores NVMe con Cloudflare');
  }

  return { score, painTags, opportunities, primaryOpportunity, primaryLabel, recommendedPlan };
}

function evaluateCommercialTraction(rawLead, audit, { hasWhatsappMobile, phoneInfo }) {
  let delta = 0;
  const tags = [];
  const rating = Number(rawLead.rating) || 0;
  const reviewsCount = Number(rawLead.reviewsCount) || 0;

  if (hasWhatsappMobile) {
    delta += 20;
    tags.push('WhatsApp Móvil Directo');
  } else if (phoneInfo.clean) {
    delta += 8;
    tags.push('Teléfono Fijo');
  } else {
    delta -= 15;
  }

  const isLargeEnterprise =
    reviewsCount >= 350 &&
    audit?.urlType === 'CUSTOM_DOMAIN' &&
    audit?.reachable &&
    audit?.hasValidSsl;

  if (isLargeEnterprise) {
    delta -= 35;
    tags.push('Empresa Grande (+350 reseñas)');
  } else if (rating > 0 && rating < 3.5) {
    tags.push('Baja calificación');
  } else if (reviewsCount >= 15 && rating >= 4.0) {
    delta += 18;
    tags.push(`Negocio Validado (${rating}★ · ${reviewsCount} reseñas)`);
  } else if (reviewsCount >= 5) {
    delta += 12;
  } else if (reviewsCount > 0) {
    delta += 6;
  }

  if (audit?.allEmails?.length > 0) {
    delta += 6;
  }

  return { delta, tags };
}

/**
 * Califica el prospecto (0 - 100) según el modelo comercial de IVIA (ivia.ingversia.com)
 * y genera los mensajes de contacto personalizados para WhatsApp y Correo.
 */
function scoreAndBuildPitch(rawLead, audit) {
  const phoneInfo = normalizeColombianPhone(rawLead.phone || '');
  const webWaInfo = audit?.whatsappWebNumber
    ? normalizeColombianPhone(audit.whatsappWebNumber)
    : { isWhatsappMobile: false, e164: '' };

  const bestWhatsappE164 = phoneInfo.isWhatsappMobile
    ? phoneInfo.e164
    : webWaInfo.isWhatsappMobile
    ? webWaInfo.e164
    : phoneInfo.e164;

  const hasWhatsappMobile = phoneInfo.isWhatsappMobile || webWaInfo.isWhatsappMobile;

  const pain = evaluateDigitalPain(audit);
  const traction = evaluateCommercialTraction(rawLead, audit, { hasWhatsappMobile, phoneInfo });

  const painTags = [...pain.painTags, ...traction.tags];
  let score = Math.max(5, Math.min(99, Math.round(pain.score + traction.delta)));

  if (pain.primaryOpportunity === 'OPTIMIZED_OR_AUTOMATION') {
    score = Math.min(score, 42);
  } else if (pain.primaryOpportunity === 'SUBOPTIMAL_WEB') {
    score = Math.min(score, !audit?.hasMobileViewport ? 48 : 42);
  }

  let priority = 'BAJA';
  if (score >= 70) priority = 'ALTA';
  else if (score >= 45) priority = 'MEDIA';

  const { cleanName, pitches } = buildColdOutreachTemplates(rawLead, audit, {
    primaryOpportunity: pain.primaryOpportunity,
    primaryLabel: pain.primaryLabel,
    recommendedPlan: pain.recommendedPlan
  });

  const whatsappUrl = bestWhatsappE164
    ? `https://wa.me/${bestWhatsappE164}?text=${encodeURIComponent(pitches.whatsappDirect)}`
    : '';

  return {
    scorerVersion: SCORER_VERSION,
    cleanName,
    score,
    priority,
    primaryOpportunity: pain.primaryOpportunity,
    primaryLabel: pain.primaryLabel,
    recommendedPlan: pain.recommendedPlan,
    painTags,
    opportunities: pain.opportunities,
    phoneClean: phoneInfo.clean,
    phoneE164: bestWhatsappE164,
    isWhatsappMobile: hasWhatsappMobile,
    phoneType: hasWhatsappMobile ? 'mobile' : phoneInfo.phoneType,
    whatsappUrl,
    pitches
  };
}

module.exports = {
  SCORER_VERSION,
  scoreAndBuildPitch,
  cleanBusinessName,
  cleanZone,
  extractLocalZone,
  analyzeMapsProfile,
  analyzeSectorContext,
  getGreetingByHour,
  buildColdOutreachTemplates
};
