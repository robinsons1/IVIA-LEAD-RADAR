const { normalizeColombianPhone } = require('../storage/db');

const SCORER_VERSION = 'ivia-v3-profile-personalized';

const UPPER_ACRONYMS = new Set([
  'IN',
  'HC',
  'SJ',
  'DGR',
  'JLC',
  'SST',
  'ACDS',
  'IPS',
  'EPS',
  'POS',
  'CRM',
  'IVIA',
  'IT',
  'TV',
  '3D',
  'VIP',
  'B2B',
  'PYME',
  'PYMES'
]);

const TITLE_CASE_OVERRIDES = {
  DR: 'Dr.',
  'DR.': 'Dr.',
  DRA: 'Dra.',
  'DRA.': 'Dra.'
};

const LOWER_CONNECTORS = new Set([
  'de',
  'del',
  'la',
  'las',
  'los',
  'y',
  'e',
  'en',
  'para',
  'por',
  'con',
  'a',
  'o',
  'el',
  'al'
]);

function capitalizeSegment(seg, isFirstWord) {
  if (!seg) return seg;
  const upper = seg.toUpperCase();
  if (TITLE_CASE_OVERRIDES[upper]) return TITLE_CASE_OVERRIDES[upper];
  if (seg.includes('&') && seg.length <= 6) return upper;
  if (UPPER_ACRONYMS.has(upper.replace(/[.,]/g, ''))) return upper;
  const lower = seg.toLowerCase();
  if (!isFirstWord && LOWER_CONNECTORS.has(lower)) return lower;
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}

/**
 * Limpia nombres largos de Google Maps (sufijos legales, pipes, subtítulos SEO y MAYÚSCULAS)
 */
function cleanBusinessName(rawName) {
  let name = String(rawName || '').trim().replace(/\s+/g, ' ');
  if (!name) return 'su negocio';

  const legalSuffixRe = /\s+(?:m[aá]s\s+)?(?:s\.?\s*a\.?\s*s\.?|ltda\.?|s\.?\s*a\.?|e\.?\s*u\.?|s\.?\s*c\.?\s*a\.?)\.?$/i;
  name = name.replace(legalSuffixRe, '').trim();

  if (name.includes('|')) {
    const parts = name
      .split('|')
      .map((p) => p.trim())
      .filter(Boolean);
    if (parts.length > 0) {
      name = parts[0].length >= 5 ? parts[0] : parts.slice(0, 2).join(' ');
    }
  }

  if (name.length > 36 && name.includes(' - ')) {
    const first = name.split(' - ')[0].trim();
    if (first.length >= 8) name = first;
  }

  if (name.length > 38 && name.includes(', ')) {
    const first = name.split(', ')[0].trim();
    if (first.length >= 10) name = first;
  }

  if (name.length > 36 && name.includes(': ')) {
    const first = name.split(': ')[0].trim();
    if (first.length >= 8) name = first;
  }

  name = name
    .replace(legalSuffixRe, '')
    .replace(/[.,\-:\s]+$/, '')
    .trim();

  const isAllUpper = !/[a-zñáéíóú]/.test(name) && name.length > 5;
  const isAllLower = !/[A-ZÑÁÉÍÓÚ]/.test(name) && name.length > 5;

  if (isAllUpper || isAllLower) {
    name = name
      .split(/\s+/)
      .map((word, idx) => {
        if (word.includes('-')) {
          return word
            .split('-')
            .map((part, subIdx) => capitalizeSegment(part, idx === 0 && subIdx === 0))
            .join('-');
        }
        return capitalizeSegment(word, idx === 0);
      })
      .join(' ');
  }

  return name || 'su negocio';
}

function cleanZone(city) {
  const raw = String(city || '').trim();
  if (!raw) return 'Bogotá';
  const first = raw.split(',')[0].trim();
  return first || 'Bogotá';
}

function getGreetingByHour(date = new Date()) {
  const hour = date.getHours();
  if (hour >= 5 && hour < 12) return 'buenos días';
  if (hour >= 12 && hour < 19) return 'buenas tardes';
  return 'buenas noches';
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

function normalizeForMatch(text = '') {
  return String(text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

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

const KNOWN_BOGOTA_ZONES = [
  'Usaquén',
  'Suba',
  'Chapinero',
  'Fontibón',
  'Engativá',
  'Kennedy',
  'Teusaquillo',
  'Barrios Unidos',
  'Puente Aranda',
  'Bosa',
  'Ciudad Bolívar',
  'Santa Fe',
  'La Candelaria',
  'San Cristóbal',
  'Rafael Uribe Uribe',
  'Tunjuelito',
  'Antonio Nariño',
  'Los Mártires',
  'Usme',
  'Salitre',
  'Cedritos',
  'Colina Campestre',
  'Colina',
  'Chicó',
  'Modelia',
  'Rosales'
];

const KNOWN_COLOMBIA_CITIES = [
  'bogota',
  'medellin',
  'cali',
  'barranquilla',
  'cartagena',
  'bucaramanga',
  'pereira',
  'manizales',
  'armenia',
  'ibague',
  'villavicencio',
  'neiva',
  'pasto',
  'monteria',
  'santa marta',
  'cucuta',
  'chia',
  'cajica',
  'soacha',
  'envigado',
  'sabaneta',
  'itagui'
];

function isStreetOrBuildingSegment(segment = '') {
  const norm = normalizeForMatch(segment);
  if (!norm || norm.length < 3) return true;
  if (/\d/.test(norm)) return true;
  if (/^(cl|calle|cra|carrera|av|avenida|dg|diagonal|tv|transversal|ac|ak|autopista|edificio|torre|oficina|consultorio|local|piso|centro comercial|cc)\b/i.test(norm)) {
    return true;
  }
  return false;
}

function extractLocalZone(cityRaw = '', addressRaw = '', cleanName = '') {
  const cityParts = String(cityRaw || '')
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);

  let city = 'Bogotá';
  let locality = '';

  if (cityParts.length >= 2) {
    locality = cityParts[0];
    city = cityParts[1];
  } else if (cityParts.length === 1) {
    city = cityParts[0];
  }

  const address = String(addressRaw || '').trim();
  const normAddress = normalizeForMatch(address);

  if (!locality && normAddress) {
    for (const z of KNOWN_BOGOTA_ZONES) {
      const re = new RegExp(`(^|[,\\s])${normalizeForMatch(z)}([,\\s]|$)`, 'i');
      if (re.test(normAddress)) {
        locality = z;
        break;
      }
    }
  }

  if (!locality && address.includes(',')) {
    const segs = address
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    for (let i = 0; i < segs.length - 1; i++) {
      const nextNorm = normalizeForMatch(segs[i + 1]);
      if (KNOWN_COLOMBIA_CITIES.some((c) => nextNorm === c || nextNorm.startsWith(c + ' '))) {
        const candidate = segs[i];
        if (!isStreetOrBuildingSegment(candidate)) {
          locality = candidate;
          break;
        }
      }
    }
  }

  const normName = normalizeForMatch(cleanName);
  const normLocality = normalizeForMatch(locality);
  const normCity = normalizeForMatch(city);

  const localityInName = Boolean(normLocality && normName.includes(normLocality));
  const cityInName = Boolean(normCity && normName.includes(normCity));

  let displayZone = '';
  let locationPhrase = '';

  if (locality && !localityInName) {
    displayZone = locality;
    locationPhrase = `en ${locality}`;
  } else if (city && !cityInName && normCity !== 'colombia') {
    displayZone = city;
    locationPhrase = `aquí en ${city}`;
  } else {
    displayZone = locality || city;
    locationPhrase = '';
  }

  return {
    city,
    locality,
    displayZone,
    locationPhrase
  };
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

function formatSecondsFromMs(ms) {
  const sec = (Number(ms) || 0) / 1000;
  return sec > 0 ? `${sec.toFixed(1)}s` : '';
}

/**
 * Construye el flujo de 2 contactos (Contacto 1 + Recordatorio 72h hábiles) + respuestas rápidas + correo humano
 */
function buildColdOutreachTemplates(rawLead, audit, scoredContext) {
  const cleanName = cleanBusinessName(rawLead.name);
  const zoneInfo = extractLocalZone(rawLead.city, rawLead.address, cleanName);
  const zone = zoneInfo.displayZone || cleanZone(rawLead.city);
  const greeting = getGreetingByHour();
  const profile = analyzeMapsProfile(rawLead, zoneInfo);
  const sector = analyzeSectorContext(rawLead.category, cleanName);
  const domain = audit?.hostname || rawLead.website || 'su página web';
  const opp = scoredContext.primaryOpportunity;
  const loc = zoneInfo.locationPhrase ? ` ${zoneInfo.locationPhrase}` : '';

  let stage1 = '';
  let findingShort = 'mejorar su presencia web';
  let emailSubject = `Consulta rápida sobre ${cleanName}`;

  if (opp === 'BROKEN_WEB') {
    findingShort = 'corregir el enlace caído en Google';
    emailSubject = `Aviso: el enlace web de ${cleanName} aparece caído en Google`;
    const symptom = describeBrokenWebSymptom(audit);

    if (!profile.isMapsLead) {
      stage1 =
        `Hola, ${greeting}. Estuve revisando la página de ${cleanName} (${domain}) ` +
        `y noté que ${symptom}, así que no les carga a los ${sector.audience}.\n\n` +
        `¿Ustedes administran el sitio internamente o tienen a alguien técnico a quien avisarle?`;
    } else if (profile.isPositiveReputation) {
      stage1 =
        `Hola, ${greeting}. Estaba viendo el perfil de ${cleanName} en Google Maps${loc}; ` +
        `${profile.mapsPhrase}, pero al entrar al enlace de su web (${domain}) ${symptom} y se pierden esos ${sector.audience}.\n\n` +
        `¿Ustedes administran el sitio internamente o tienen a alguien técnico a quien avisarle?`;
    } else {
      const mapsNote =
        profile.tier === 'NO_REVIEWS'
          ? `Estaba viendo el perfil de ${cleanName} en Google Maps${loc} y noté que el enlace a su página (${domain}) ${symptom}.`
          : `Estaba revisando el perfil de ${cleanName} en Google Maps${loc} (${profile.mapsPhrase}) y noté que el enlace a su página (${domain}) ${symptom}.`;
      stage1 =
        `Hola, ${greeting}. ${mapsNote}\n\n` +
        `¿Ustedes administran el sitio internamente o tienen a alguien técnico a quien avisarle?`;
    }
  } else if (opp === 'NO_WEBSITE') {
    findingShort = 'montar su página web propia';
    emailSubject = `Consulta sobre la ficha de ${cleanName} en Google Maps`;

    if (!profile.isMapsLead) {
      stage1 =
        `Hola, ${greeting}. Estuve buscando información de ${cleanName}${loc} y noté que aún no tienen página web propia para ${sector.webGoal}.\n\n` +
        `¿Actualmente manejan todo por WhatsApp y referidos o tienen pensado montar su web?`;
    } else if (profile.tier === 'NO_REVIEWS') {
      stage1 =
        `Hola, ${greeting}. Vi la ficha de ${cleanName} en Google Maps${loc}; noté que todavía no tienen reseñas ni una página web enlazada para ${sector.webGoal}.\n\n` +
        `¿Actualmente manejan todo por WhatsApp y referidos o tienen pensado montar su web?`;
    } else if (profile.tier === 'FEW_HIGH') {
      stage1 =
        `Hola, ${greeting}. Vi el perfil de ${cleanName} en Google Maps${loc}; ${profile.mapsPhrase}, ` +
        `y noté que aún no tienen página web enlazada para respaldar esa buena imagen y ${sector.webGoal}.\n\n` +
        `¿Actualmente manejan todo por WhatsApp y referidos o tienen pensado montar su web?`;
    } else if (profile.tier === 'FEW_MID') {
      stage1 =
        `Hola, ${greeting}. Vi el perfil de ${cleanName} en Google Maps${loc}; ${profile.mapsPhrase}, ` +
        `pero todavía no tienen página web enlazada para ${sector.webGoal}.\n\n` +
        `¿Actualmente manejan todo por WhatsApp y referidos o tienen pensado montar su web?`;
    } else if (profile.tier === 'LOW_RATING_MANY' || profile.tier === 'LOW_RATING_FEW') {
      stage1 =
        `Hola, ${greeting}. Vi el perfil de ${cleanName} en Google Maps${loc}; ${profile.mapsPhrase}, ` +
        `pero noté que no tienen una página web propia enlazada donde mostrar información oficial y ${sector.webGoal}.\n\n` +
        `¿Actualmente atienden solo por teléfono/WhatsApp o han evaluado montar su web?`;
    } else {
      stage1 =
        `Hola, ${greeting}. Vi el perfil de ${cleanName} en Google Maps${loc}; ${profile.mapsPhrase}, ` +
        `pero noté que aún no tienen página web enlazada para ${sector.webGoal}.\n\n` +
        `¿Actualmente manejan todo por WhatsApp y referidos o tienen pensado montar su web?`;
    }
  } else if (opp === 'SOCIAL_ONLY') {
    const channel = formatPlatformLabel(audit?.hostname);
    findingShort = 'tener su página web propia';
    emailSubject = `Consulta sobre el enlace de ${cleanName} en Google Maps`;

    if (!profile.isMapsLead) {
      stage1 =
        `Hola, ${greeting}. Estuve revisando el perfil de ${cleanName}${loc} y noté que su enlace web dirige solo a ${channel} en lugar de una página propia.\n\n` +
        `¿Lo manejan así por elección propia o es algo que tienen pendiente?`;
    } else if (profile.tier === 'NO_REVIEWS') {
      stage1 =
        `Hola, ${greeting}. Vi la ficha de ${cleanName} en Google Maps${loc}; noté que todavía no tienen reseñas y que el enlace web dirige solo a ${channel} en lugar de una página propia.\n\n` +
        `¿Lo manejan así por elección propia o es algo que tienen pendiente?`;
    } else if (profile.tier === 'LOW_RATING_MANY' || profile.tier === 'LOW_RATING_FEW') {
      stage1 =
        `Hola, ${greeting}. Estaba viendo el perfil de ${cleanName} en Google Maps${loc} (${profile.mapsPhrase}) y noté que el enlace web lleva solo a ${channel} en lugar de una página propia.\n\n` +
        `¿Lo manejan así por elección propia o han pensado montar un sitio propio?`;
    } else {
      stage1 =
        `Hola, ${greeting}. Estaba viendo el perfil de ${cleanName} en Google Maps${loc}; ${profile.mapsPhrase}, ` +
        `pero noté que el enlace web dirige solo a ${channel} en lugar de una página propia para sus ${sector.audience}.\n\n` +
        `¿Lo manejan así por elección propia o es algo que tienen pendiente?`;
    }
  } else if (opp === 'FREE_BUILDER') {
    const platform = formatPlatformLabel(audit?.hostname);
    const hasCorpMail = Boolean(audit?.hasMxRecords) || (audit?.corporateEmails?.length || 0) > 0;
    findingShort = 'pasar su web a dominio propio (.com)';
    emailSubject = `Consulta sobre la web de ${cleanName}`;
    const mailDetail = hasCorpMail ? '' : ' y sin correo corporativo';

    if (!profile.isMapsLead) {
      stage1 =
        `Hola, ${greeting}. Estuve viendo la página de ${cleanName}${loc} y noté que sigue en un enlace gratuito (${platform})${mailDetail}.\n\n` +
        `¿Han pensado en pasarla a dominio propio (.com) o por ahora la mantienen así?`;
    } else if (profile.tier === 'NO_REVIEWS' || profile.tier === 'LOW_RATING_FEW') {
      stage1 =
        `Hola, ${greeting}. Vi el perfil de ${cleanName} en Google Maps${loc} y noté que su página sigue en un enlace gratuito (${platform})${mailDetail}.\n\n` +
        `¿Han pensado en pasarla a dominio propio (.com) o por ahora la mantienen así?`;
    } else {
      stage1 =
        `Hola, ${greeting}. Vi el perfil de ${cleanName} en Google Maps${loc}; ${profile.mapsPhrase}, ` +
        `pero noté que su página sigue en un enlace gratuito (${platform})${mailDetail}.\n\n` +
        `¿Han pensado en pasarla a dominio propio (.com) o por ahora la mantienen así?`;
    }
  } else if (opp === 'NO_SSL') {
    findingShort = 'activar el certificado de seguridad (SSL)';
    emailSubject = `Aviso: la web de ${cleanName} muestra alerta de "Sitio no seguro"`;
    const intro = !profile.isMapsLead
      ? `Entré a la página de ${cleanName} (${domain})`
      : profile.isPositiveReputation
      ? `Vi el perfil de ${cleanName} en Google Maps${loc} (${profile.mapsPhrase}), pero al entrar a su página (${domain})`
      : `Entré a la página de ${cleanName} (${domain}) desde su ficha de Google Maps${loc}`;
    stage1 =
      `Hola, ${greeting}. ${intro} y noté que el navegador muestra una alerta de "Sitio no seguro" a los ${sector.audience} al abrirla.\n\n` +
      `¿Ustedes manejan el mantenimiento de la página o tienen proveedor externo para revisarlo?`;
  } else if (opp === 'GENERIC_EMAIL') {
    const genEmail = audit?.genericEmails?.[0] || '';
    findingShort = `configurar correo corporativo (@${domain})`;
    emailSubject = `Consulta rápida sobre el correo de ${cleanName}`;
    const mapsPrefix = !profile.isMapsLead
      ? `Estuve viendo la página de ${cleanName}`
      : profile.tier === 'NO_REVIEWS' || profile.tier === 'LOW_RATING_FEW'
      ? `Estuve viendo la ficha de ${cleanName} en Google Maps${loc} y entré a su página (${domain})`
      : `Estuve viendo la ficha de ${cleanName} en Google Maps${loc} (${profile.mapsPhrase}) y entré a su página (${domain})`;

    if (genEmail) {
      const provider = getGenericEmailProviderLabel(genEmail);
      stage1 =
        `Hola, ${greeting}. ${mapsPrefix}. ` +
        `Se ve muy bien, solo noté que publican un correo de ${provider} en lugar de uno con su propio dominio (@${domain}).\n\n` +
        `¿No lo han configurado todavía o prefieren manejarlo así?`;
    } else {
      stage1 =
        `Hola, ${greeting}. ${mapsPrefix}. ` +
        `Se ve muy bien, solo noté que el dominio todavía no tiene buzones corporativos configurados (@${domain}) para atender a sus ${sector.audience}.\n\n` +
        `¿No los han activado todavía o manejan el correo por otro lado?`;
    }
  } else if (opp === 'SUBOPTIMAL_WEB') {
    const missingItems = [];
    if (!audit?.hasMobileViewport) missingItems.push('adaptación para celular');
    if (audit?.isSlow) {
      const secStr = formatSecondsFromMs(audit.loadTimeMs);
      missingItems.push(secStr ? `velocidad de carga (tarda ~${secStr})` : 'carga rápida');
    }
    if (missingItems.length === 0 && audit && !audit.hasWhatsappWidget) {
      missingItems.push('botón directo de WhatsApp para los visitantes');
    }
    const detail = missingItems.length > 0 ? missingItems.join(' y ') : 'optimización móvil';
    findingShort = `mejorar la ${detail} en su web`;
    emailSubject = `Detalle rápido en la web de ${cleanName}`;

    const intro = !profile.isMapsLead
      ? `Estaba viendo la página de ${cleanName} (${domain})`
      : profile.isPositiveReputation
      ? `Estaba viendo el perfil de ${cleanName} en Google Maps${loc} (${profile.mapsPhrase}) y entré a su página (${domain})`
      : `Estaba viendo la página de ${cleanName} (${domain}) desde su perfil en Google Maps${loc}`;

    stage1 =
      `Hola, ${greeting}. ${intro}. ` +
      `Se ve muy bien, solo noté un detalle: en el celular le falta ${detail}.\n\n` +
      `¿Ustedes mismos administran la web o alguien externo les hace esos ajustes?`;
  } else {
    findingShort = 'automatizar citas o cotizaciones';
    emailSubject = `Consulta rápida para ${cleanName}`;

    let webNote = 'tienen muy buena presencia digital';
    if (audit?.softErrorWarning) {
      webNote = `su página (${domain}) carga bien, aunque por dentro arroja un error HTTP ${audit.statusCode || 500} que puede frenar el posicionamiento en Google`;
    } else if (audit && audit.reachable && !audit.hasWhatsappWidget) {
      webNote = `tienen su página al día (${domain}), aunque no vi un botón rápido de WhatsApp a primera vista`;
    }

    if (!profile.isMapsLead) {
      stage1 =
        `Hola, ${greeting}. Estuve revisando la página de ${cleanName} (${domain}); ${webNote}.\n\n` +
        `Por curiosidad, ¿hoy manejan el tema de ${sector.autoGoal} de forma manual por WhatsApp o ya lo tienen automatizado?`;
    } else if (profile.tier === 'NO_REVIEWS') {
      stage1 =
        `Hola, ${greeting}. Vi la ficha de ${cleanName} en Google Maps${loc} y su página (${domain}); ${webNote}, aunque todavía no tienen reseñas en Google.\n\n` +
        `Por curiosidad, ¿hoy manejan el tema de ${sector.autoGoal} de forma manual o ya tienen algún sistema conectado?`;
    } else if (profile.tier === 'LOW_RATING_MANY' || profile.tier === 'LOW_RATING_FEW') {
      stage1 =
        `Hola, ${greeting}. Vi el perfil de ${cleanName} en Google Maps${loc} y su página (${domain}); ${webNote}.\n\n` +
        `Por curiosidad, ¿hoy manejan el seguimiento de ${sector.audience} y el tema de ${sector.autoGoal} de forma manual o ya lo tienen automatizado?`;
    } else {
      stage1 =
        `Hola, ${greeting}. Vi el perfil de ${cleanName} en Google Maps${loc}; ${profile.mapsPhrase} y ${webNote}.\n\n` +
        `Por curiosidad, ¿hoy manejan el tema de ${sector.autoGoal} de forma manual por WhatsApp o ya lo tienen automatizado?`;
    }
  }

  let stage2 = '';
  if (opp === 'BROKEN_WEB' || opp === 'NO_SSL') {
    stage2 =
      `Hola de nuevo, ${greeting}. Te dejo el pantallazo de lo que sale al intentar abrir el enlace de ${cleanName} desde Google, ` +
      `por si el mensaje anterior quedó abajo en el chat.`;
  } else if (opp === 'NO_WEBSITE' && profile.tier === 'NO_REVIEWS') {
    stage2 =
      `Hola, ${greeting}. Te escribo rápido por si el mensaje de hace unos días quedó enterrado. ` +
      `¿Al final sí tienen en el radar montar su web y darle más visibilidad a la ficha de ${cleanName} en Google o por ahora siguen como están?`;
  } else {
    stage2 =
      `Hola, ${greeting}. Te escribo rápido por si el mensaje de hace unos días quedó enterrado. ` +
      `¿Al final sí tienen en el radar ${findingShort} para ${cleanName} este mes o por ahora siguen como están?`;
  }

  const stage3 =
    `Hola, ${greeting}. Soy Robin, manejo soluciones web para negocios aquí en Bogotá (IVIA). ` +
    `Como vi que ${cleanName} ${profile.reputationShort} pero le falta ${findingShort}, ` +
    `si les sirve les puedo armar una vista previa rápida sin costo — trabajamos con cero anticipos y solo pagan si les gusta funcionando. ¿Les gustaría verla?`;

  const stage4 =
    `Hola, ${greeting}. Para no ser intenso, dejo el tema hasta aquí. ` +
    `Si más adelante necesitan ayuda con la página web o correos corporativos de ${cleanName}, me escriben por este mismo número con toda confianza. ¡Muchos éxitos con el negocio!`;

  let graciasReply = '';
  if (opp === 'BROKEN_WEB' || opp === 'NO_SSL') {
    graciasReply =
      `Con gusto. Sí, justo a eso nos dedicamos aquí en Bogotá (IVIA). ` +
      `Si quieres reviso en 5 minutos si el problema es de servidor, certificado SSL o vencimiento del dominio y te digo exactamente qué pasa, sin costo. ` +
      `¿Prefieres que te cuente por aquí o te llamo 2 minutos mañana?`;
  } else if (opp === 'NO_WEBSITE' || opp === 'SOCIAL_ONLY' || opp === 'FREE_BUILDER') {
    graciasReply =
      `Con gusto. Justo a eso nos dedicamos aquí en Bogotá (IVIA). ` +
      `Si quieres te armo un borrador rápido sin costo de cómo se vería ${cleanName} con dominio propio y botón a WhatsApp, sin anticipos ni compromisos. ` +
      `¿Prefieres que te lo pase por aquí o conversamos 2 minutos mañana?`;
  } else if (opp === 'GENERIC_EMAIL') {
    graciasReply =
      `Con gusto. Justo eso lo resolvemos muy rápido en IVIA: ` +
      `podemos dejarles los correos corporativos (@${domain}) funcionando en Gmail, Outlook o celular sin perder lo que ya tienen. ` +
      `¿Prefieres que te cuente cómo funciona por aquí o te llamo 2 minutos mañana?`;
  } else {
    graciasReply =
      `Con gusto. Sí, justo a eso nos dedicamos aquí en Bogotá (IVIA). ` +
      `Si quieres reviso en 5 minutos el detalle técnico de ${cleanName} y te cuento exactamente qué se puede optimizar, sin costo. ` +
      `¿Prefieres que te escriba por aquí o te llamo 2 minutos mañana?`;
  }

  const replies = {
    gracias: graciasReply,
    quien:
      `¡Hola! Soy Robin, de IVIA (Ingversia) aquí en Bogotá. Estaba revisando negocios del sector en Google Maps y vi el caso puntual de ${cleanName} (puntualmente lo de ${findingShort}). ` +
      `No quería mandar publicidad larga sin preguntar: nosotros montamos y administramos páginas web y correos corporativos para negocios locales sin cobrar anticipos ` +
      `(primero ves tu sitio en línea y solo pagas si lo apruebas). ¿Te interesaría ver una propuesta rápida para ${cleanName}?`,
    precio:
      `Para darte el número claro de una vez: manejamos planes llave en mano sin permanencia ni anticipos ` +
      `(incluye diseño, dominio, hosting NVMe, SSL, copias de seguridad y soporte).\n` +
      `- Plan Básico: $89.000/mes ($890.000/año) — sitio One-Page + 1 correo corporativo.\n` +
      `- Plan Pro Empresa: $149.000/mes ($1.490.000/año) — sitio multi-página + 3 correos corporativos + 2 cambios/mes.\n` +
      `- Tienda Online: $189.000/mes ($1.890.000/año) — Nequi, PSE y tarjetas con 0% comisiones.\n` +
      `- En Plan Anual quedan 2 meses gratis y setup $0.\n\n` +
      `Lo mejor es que no pagas nada al inicio: la montamos en ~7 a 8 días hábiles, la pruebas en vivo y solo pagas si la apruebas. ¿Necesitarían también correos corporativos o solo la página?`,
    info:
      `Claro que sí, en resumen te entregamos en ~7 a 8 días hábiles:\n` +
      `• Página web rápida adaptada a celular con botón directo a WhatsApp y Google Maps\n` +
      `• Dominio propio (.com / .co) y certificado de seguridad SSL\n` +
      `• Correos corporativos (@tunegocio.com) sin spam (compatibles con Outlook, Gmail o celular)\n` +
      `• Cero anticipos: solo pagas cuando ves el sitio funcionando y lo apruebas (desde $89.000/mes).\n\n` +
      `Puedes ver nuestro trabajo en https://ivia.ingversia.com. Si quieres, esta semana te armo un borrador visual para ${cleanName} sin compromiso. ¿Te parece?`,
    noAhora:
      `Súper válido, si hoy les funciona bien así está perfecto. ` +
      `Si en algún momento quieren evaluar cómo se vería su página para captar ${sector.audience} que buscan en Google, aquí queda mi contacto sin compromiso. ¡Un saludo!`
  };

  return {
    cleanName,
    pitches: {
      whatsappDirect: stage1,
      whatsappAutomation: stage3,
      cadence: {
        stage1,
        stage2,
        stage3,
        stage4
      },
      replies,
      emailSubject,
      emailBody: `${stage1}\n\nQuedo atento.\nRobin · IVIA (Ingversia)`,
      personalization: {
        tier: profile.tier,
        tierLabel: profile.tierLabel,
        ratingStr: profile.ratingStr,
        reviewsCount: profile.reviewsCount,
        reviewsLabel: profile.reviewsLabel,
        localZone: zone,
        mapsPhrase: profile.mapsPhrase,
        findingShort,
        audience: sector.audience,
        isMapsLead: profile.isMapsLead
      }
    }
  };
}

/**
 * Califica el prospecto (0 - 100) según el modelo comercial de IVIA (ivia.ingversia.com)
 * y genera los mensajes de contacto personalizados para WhatsApp y Correo.
 */
function scoreAndBuildPitch(rawLead, audit) {
  let score = 0;
  const painTags = [];
  const opportunities = [];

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

  let primaryOpportunity = 'OPTIMIZED_OR_AUTOMATION';
  let primaryLabel = 'Automatización / Sistemas a Medida';
  let recommendedPlan = 'Sistemas a la Medida / Automatización IVIA';

  // 1. Evaluar Dolor Digital Principal (Máxima prioridad: Sin web y Sin correo corporativo)
  if (!audit || audit.urlType === 'NO_WEBSITE') {
    score += 58;
    primaryOpportunity = 'NO_WEBSITE';
    primaryLabel = 'Sin Página Web';
    recommendedPlan = 'Plan Básico ($89.000/mes) o Pro Empresa ($149.000/mes)';
    painTags.push('Sin Sitio Web');
    painTags.push('Sin Dominio Propio');
    opportunities.push('Crear sitio web profesional + dominio propio + correo corporativo');
  } else if (audit.urlType === 'SOCIAL_ONLY') {
    score += 50;
    primaryOpportunity = 'SOCIAL_ONLY';
    primaryLabel = `Solo Redes (${audit.hostname})`;
    recommendedPlan = 'Plan Pro Empresa ($149.000/mes) · Web + Dominio + 3 Correos';
    painTags.push(`Solo usa ${audit.hostname}`);
    painTags.push('Sin Dominio Corporativo');
    opportunities.push('Pasar de depender solo de redes sociales a tener portal oficial en Google');
  } else if (audit.urlType !== 'INVALID_URL' && !audit.reachable) {
    score += 52;
    primaryOpportunity = 'BROKEN_WEB';
    primaryLabel = 'Sitio Web Caído / Error';
    recommendedPlan = 'Rescate Web Urgente — Plan Pro Empresa ($149.000/mes)';
    painTags.push(`Web Caída (${audit.error || 'Error'})`);
    if (audit.urlType === 'FREE_BUILDER') {
      painTags.push('Subdominio Gratuito Caído');
    }
    opportunities.push('Su enlace en Google Maps está roto o vencido: pérdida directa de clientes');
  } else if (audit.urlType === 'FREE_BUILDER') {
    score += 42;
    primaryOpportunity = 'FREE_BUILDER';
    primaryLabel = `Web Gratuita (${audit.hostname})`;
    recommendedPlan = 'Plan Básico ($89.000/mes) o Pro Empresa ($149.000/mes)';
    painTags.push('Dominio Gratuito');
    opportunities.push('Migrar de plataforma gratuita a dominio corporativo propio con SSL');
  } else {
    // Tiene dominio propio y carga: revisamos SSL y falta de correo corporativo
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
          recommendedPlan = 'Correo Corporativo Oficial + Plan Pro Empresa ($149.000/mes)';
        }
        painTags.push(`Solo usa ${audit.genericEmails[0]}`);
      } else {
        score += 40;
        if (primaryOpportunity === 'OPTIMIZED_OR_AUTOMATION') {
          primaryOpportunity = 'GENERIC_EMAIL';
          primaryLabel = 'Usa Correo Genérico (@gmail)';
          recommendedPlan = 'Correo Corporativo Oficial + Administración Web';
        }
        painTags.push(`Publica ${audit.genericEmails[0]}`);
      }
      opportunities.push('Reemplazar correo genérico por buzones corporativos (@suempresa.com)');
    } else if (!hasGenericEmail && !hasCorporateEmail && !audit.hasMxRecords) {
      score += 44;
      if (primaryOpportunity === 'OPTIMIZED_OR_AUTOMATION') {
        primaryOpportunity = 'GENERIC_EMAIL';
        primaryLabel = 'Sin Correo Corporativo (Sin MX)';
        recommendedPlan = 'Correo Corporativo Oficial (@suempresa.com)';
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
  }

  // 2. Evaluar Tracción Comercial (Capacidad de pago y contactabilidad)
  const rating = Number(rawLead.rating) || 0;
  const reviewsCount = Number(rawLead.reviewsCount) || 0;

  if (hasWhatsappMobile) {
    score += 20;
    painTags.push('WhatsApp Móvil Directo');
  } else if (phoneInfo.clean) {
    score += 8;
    painTags.push('Teléfono Fijo');
  } else {
    score -= 15;
  }

  const isLargeEnterprise =
    reviewsCount >= 350 &&
    audit?.urlType === 'CUSTOM_DOMAIN' &&
    audit?.reachable &&
    audit?.hasValidSsl;

  if (isLargeEnterprise) {
    score -= 35;
    painTags.push('Empresa Grande (+350 reseñas)');
  } else if (rating > 0 && rating < 3.5) {
    painTags.push('Baja calificación');
  } else if (reviewsCount >= 15 && rating >= 4.0) {
    score += 18;
    painTags.push(`Negocio Validado (${rating}★ · ${reviewsCount} reseñas)`);
  } else if (reviewsCount >= 5) {
    score += 12;
  } else if (reviewsCount > 0) {
    score += 6;
  }

  if (audit?.allEmails?.length > 0) {
    score += 6;
  }

  score = Math.max(5, Math.min(99, Math.round(score)));

  // Si ya tiene página web con SSL y correo corporativo activo, mantener puntaje bajo
  if (primaryOpportunity === 'OPTIMIZED_OR_AUTOMATION') {
    score = Math.min(score, 42);
  } else if (primaryOpportunity === 'SUBOPTIMAL_WEB') {
    score = Math.min(score, !audit?.hasMobileViewport ? 48 : 42);
  }

  let priority = 'BAJA';
  if (score >= 70) priority = 'ALTA';
  else if (score >= 45) priority = 'MEDIA';

  // 3. Construir Mensajes Personalizados Humanos (Contacto 1 + Recordatorio 72h hábiles + Respuestas + Email)
  const { cleanName, pitches } = buildColdOutreachTemplates(rawLead, audit, {
    primaryOpportunity,
    primaryLabel,
    recommendedPlan
  });

  const whatsappUrl = bestWhatsappE164
    ? `https://wa.me/${bestWhatsappE164}?text=${encodeURIComponent(pitches.whatsappDirect)}`
    : '';

  return {
    scorerVersion: SCORER_VERSION,
    cleanName,
    score,
    priority,
    primaryOpportunity,
    primaryLabel,
    recommendedPlan,
    painTags,
    opportunities,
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
