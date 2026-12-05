const { normalizeForMatch } = require('./businessNormalizer');

function formatRating(rating) {
  const num = Number(rating) || 0;
  if (num <= 0) return '';
  return num.toFixed(1);
}

function formatReviewsLabel(count) {
  const n = Math.max(0, Math.round(Number(count) || 0));
  if (n === 0) return 'sin reseñas';
  if (n === 1) return '1 reseña';
  return `${n} reseñas`;
}

function formatPlatformLabel(hostname = '') {
  const h = String(hostname || '').toLowerCase();
  if (h.includes('wa.me') || h.includes('whatsapp')) return 'WhatsApp';
  if (h.includes('instagram')) return 'Instagram';
  if (h.includes('facebook') || h.includes('fb.')) return 'Facebook';
  if (h.includes('linktr.ee')) return 'Linktree';
  if (h.includes('webnode')) return 'Webnode';
  if (h.includes('wixsite')) return 'Wix';
  if (h.includes('amawebs')) return 'Amawebs';
  if (h.includes('blogspot')) return 'Blogger';
  if (h.includes('wordpress.com')) return 'WordPress gratuito';
  if (h.includes('sites.google')) return 'Google Sites';
  if (h.includes('canva.site')) return 'Canva';
  return h || 'un enlace externo';
}

function getGenericEmailProviderLabel(email = '') {
  const domain = String(email || '').split('@')[1] || '';
  if (domain.includes('gmail')) return 'Gmail';
  if (domain.includes('hotmail') || domain.includes('outlook') || domain.includes('live')) {
    return 'Hotmail/Outlook';
  }
  if (domain.includes('yahoo')) return 'Yahoo';
  return 'correo gratuito';
}

function formatSecondsFromMs(ms) {
  const sec = (Number(ms) || 0) / 1000;
  return sec > 0 ? `${sec.toFixed(1)}s` : '';
}

function describeBrokenWebSymptom(audit) {
  const err = String(audit?.error || '').toUpperCase();
  const status = Number(audit?.statusCode) || 0;
  if (err.includes('ENOTFOUND') || err.includes('DNS')) {
    return 'aparece caído (como si el dominio estuviera vencido o mal enlazado)';
  }
  if (err.includes('CERT') || err.includes('TLS') || err.includes('SSL') || err.includes('ALTNAME')) {
    return 'muestra un error de certificado de seguridad que bloquea la entrada';
  }
  if (err.includes('TIMEOUT') || err.includes('ABORT')) {
    return 'se queda cargando y no termina de abrir';
  }
  if (status >= 400) {
    return `arroja un error (HTTP ${status}) al intentar abrirlo`;
  }
  return 'aparece caído y no les carga';
}

function analyzeMapsProfile(rawLead, zoneInfo = null) {
  const isMapsLead =
    Boolean(rawLead?.mapsUrl) || String(rawLead?.searchQuery || '') !== 'Auditoría Manual';
  const reviewsCount = Math.max(0, Math.round(Number(rawLead?.reviewsCount) || 0));
  const rating = Number(rawLead?.rating) || 0;
  const ratingStr = formatRating(rating);
  const reviewsLabel = formatReviewsLabel(reviewsCount);
  const zoneSuffix = zoneInfo?.locationPhrase ? ` ${zoneInfo.locationPhrase}` : '';

  if (!isMapsLead) {
    return {
      isMapsLead: false,
      tier: 'NO_MAPS',
      tierLabel: 'Auditoría manual',
      rating,
      ratingStr: '',
      reviewsCount: 0,
      reviewsLabel: 'sin ficha Maps',
      mapsPhrase: '',
      reputationShort: 'está buscando fortalecer su presencia digital',
      isPositiveReputation: false,
      zoneSuffix
    };
  }

  if (reviewsCount === 0 || rating <= 0) {
    return {
      isMapsLead: true,
      tier: 'NO_REVIEWS',
      tierLabel: 'Sin reseñas en Maps',
      rating: 0,
      ratingStr: '',
      reviewsCount: 0,
      reviewsLabel: 'sin reseñas',
      mapsPhrase: 'todavía no tienen reseñas registradas en Google Maps',
      reputationShort: 'todavía está arrancando su presencia en Google',
      isPositiveReputation: false,
      zoneSuffix
    };
  }

  if (rating < 3.8) {
    if (reviewsCount >= 30) {
      return {
        isMapsLead: true,
        tier: 'LOW_RATING_MANY',
        tierLabel: `${reviewsCount} reseñas · ${ratingStr}★ (por mejorar)`,
        rating,
        ratingStr,
        reviewsCount,
        reviewsLabel,
        mapsPhrase: `tienen bastante movimiento en Google Maps (${reviewsLabel})`,
        reputationShort: 'ya recibe búsquedas en Google Maps',
        isPositiveReputation: false,
        zoneSuffix
      };
    }
    return {
      isMapsLead: true,
      tier: 'LOW_RATING_FEW',
      tierLabel: `${reviewsLabel} · ${ratingStr}★ (por mejorar)`,
      rating,
      ratingStr,
      reviewsCount,
      reviewsLabel,
      mapsPhrase: 'ya aparecen en Google Maps',
      reputationShort: 'ya aparece cuando los buscan en Google Maps',
      isPositiveReputation: false,
      zoneSuffix
    };
  }

  if (reviewsCount <= 5) {
    if (rating >= 4.5) {
      return {
        isMapsLead: true,
        tier: 'FEW_HIGH',
        tierLabel: `Pocas reseñas · Alta (${ratingStr}★ · ${reviewsLabel})`,
        rating,
        ratingStr,
        reviewsCount,
        reviewsLabel,
        mapsPhrase: `tienen muy buena calificación (${ratingStr}★), aunque todavía con poquitas reseñas (${reviewsCount})`,
        reputationShort: `tiene excelente calificación (${ratingStr}★) y está empezando a sumar reseñas`,
        isPositiveReputation: false,
        zoneSuffix
      };
    }
    return {
      isMapsLead: true,
      tier: 'FEW_MID',
      tierLabel: `Pocas reseñas · Media (${ratingStr}★ · ${reviewsLabel})`,
      rating,
      ratingStr,
      reviewsCount,
      reviewsLabel,
      mapsPhrase: `tienen ${ratingStr}★ con ${reviewsLabel} en Google Maps`,
      reputationShort: 'está empezando a posicionarse en Google Maps',
      isPositiveReputation: false,
      zoneSuffix
    };
  }

  if (reviewsCount <= 29) {
    if (rating >= 4.5) {
      return {
        isMapsLead: true,
        tier: 'MOD_HIGH',
        tierLabel: `Moderadas · Alta (${ratingStr}★ · ${reviewsLabel})`,
        rating,
        ratingStr,
        reviewsCount,
        reviewsLabel,
        mapsPhrase: `tienen muy buena calificación (${ratingStr}★ en ${reviewsLabel})`,
        reputationShort: `tiene muy buena reputación en Google (${ratingStr}★ y ${reviewsLabel})`,
        isPositiveReputation: true,
        zoneSuffix
      };
    }
    return {
      isMapsLead: true,
      tier: 'MOD_MID',
      tierLabel: `Moderadas · Media (${ratingStr}★ · ${reviewsLabel})`,
      rating,
      ratingStr,
      reviewsCount,
      reviewsLabel,
      mapsPhrase: `ya tienen buen movimiento en Google Maps (${reviewsLabel} y ${ratingStr}★)`,
      reputationShort: `ya tiene buen movimiento en Google (${reviewsLabel})`,
      isPositiveReputation: rating >= 4.2,
      zoneSuffix
    };
  }

  if (reviewsCount <= 149) {
    if (rating >= 4.5) {
      return {
        isMapsLead: true,
        tier: 'MANY_HIGH',
        tierLabel: `Muchas · Alta (${ratingStr}★ · ${reviewsLabel})`,
        rating,
        ratingStr,
        reviewsCount,
        reviewsLabel,
        mapsPhrase: `están súper bien valorados en Google Maps (${ratingStr}★ con ${reviewsLabel})`,
        reputationShort: `está súper bien valorado en Google (${ratingStr}★ y ${reviewsLabel})`,
        isPositiveReputation: true,
        zoneSuffix
      };
    }
    return {
      isMapsLead: true,
      tier: 'MANY_MID',
      tierLabel: `Muchas · Media (${ratingStr}★ · ${reviewsLabel})`,
      rating,
      ratingStr,
      reviewsCount,
      reviewsLabel,
      mapsPhrase: `ya tienen bastante trayectoria en Google Maps (${reviewsLabel} y ${ratingStr}★)`,
      reputationShort: `ya tiene trayectoria consolidada en Google (${reviewsLabel})`,
      isPositiveReputation: rating >= 4.2,
      zoneSuffix
    };
  }

  if (rating >= 4.5) {
    return {
      isMapsLead: true,
      tier: 'MEGA_HIGH',
      tierLabel: `Destacado · Alta (${ratingStr}★ · ${reviewsLabel})`,
      rating,
      ratingStr,
      reviewsCount,
      reviewsLabel,
      mapsPhrase: `tienen un respaldo muy fuerte en Google Maps (${ratingStr}★ con ${reviewsLabel})`,
      reputationShort: `tiene un respaldo enorme en Google (${ratingStr}★ y ${reviewsLabel})`,
      isPositiveReputation: true,
      zoneSuffix
    };
  }

  return {
    isMapsLead: true,
    tier: 'MEGA_MID',
    tierLabel: `Destacado · Media (${ratingStr}★ · ${reviewsLabel})`,
    rating,
    ratingStr,
    reviewsCount,
    reviewsLabel,
    mapsPhrase: `tienen muchísimo movimiento en Google Maps (${reviewsLabel} y ${ratingStr}★)`,
    reputationShort: `tiene muchísimo movimiento en Google (${reviewsLabel})`,
    isPositiveReputation: rating >= 4.2,
    zoneSuffix
  };
}

function analyzeSectorContext(category = '', cleanName = '') {
  const combined = normalizeForMatch(`${category} ${cleanName}`);

  if (/(dental|dentist|odont|clinica|medic|salud|ips|terap|psicolog|optometr|urgencias dentales)/i.test(combined)) {
    return {
      sectorKey: 'salud',
      audience: 'pacientes',
      webGoal: 'mostrar sus tratamientos, horarios y facilitar que les agenden cita',
      autoGoal: 'agendar citas y responder dudas frecuentes'
    };
  }

  if (/(inmobiliar|bienes raices|finca raiz|arriendo|alquiler)/i.test(combined)) {
    return {
      sectorKey: 'inmobiliaria',
      audience: 'clientes',
      webGoal: 'mostrar sus inmuebles disponibles y dar más respaldo',
      autoGoal: 'mostrar propiedades y coordinar visitas'
    };
  }

  if (/(abogad|bufete|juridic|legal)/i.test(combined)) {
    return {
      sectorKey: 'legal',
      audience: 'clientes',
      webGoal: 'presentar sus áreas de práctica con respaldo propio',
      autoGoal: 'agendar asesorías y filtrar consultas iniciales'
    };
  }

  if (/(contab|contador|tributar|auditor|asesor|seguridad y salud|ocupacional|sst|consultor)/i.test(combined)) {
    return {
      sectorKey: 'servicios',
      audience: 'clientes',
      webGoal: 'presentar sus servicios empresariales con respaldo propio',
      autoGoal: 'agendar asesorías y enviar cotizaciones'
    };
  }

  if (/(ferreter|tienda|herramient|comercial|repuesto|almacen|distribuidor)/i.test(combined)) {
    return {
      sectorKey: 'comercio',
      audience: 'clientes',
      webGoal: 'mostrar su catálogo y facilitar cotizaciones',
      autoGoal: 'manejar cotizaciones, pedidos o catálogo'
    };
  }

  return {
    sectorKey: 'general',
    audience: 'clientes',
    webGoal: 'mostrar sus servicios con respaldo propio',
    autoGoal: 'agendar citas y enviar cotizaciones'
  };
}

module.exports = {
  formatRating,
  formatReviewsLabel,
  formatPlatformLabel,
  getGenericEmailProviderLabel,
  formatSecondsFromMs,
  describeBrokenWebSymptom,
  analyzeMapsProfile,
  analyzeSectorContext
};
