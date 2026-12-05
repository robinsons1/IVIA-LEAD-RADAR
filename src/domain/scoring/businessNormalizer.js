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

function normalizeForMatch(text = '') {
  return String(text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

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

function getGreetingByHour(date = new Date()) {
  const hour = date.getHours();
  if (hour >= 5 && hour < 12) return 'buenos días';
  if (hour >= 12 && hour < 19) return 'buenas tardes';
  return 'buenas noches';
}

module.exports = {
  cleanBusinessName,
  cleanZone,
  normalizeForMatch,
  extractLocalZone,
  getGreetingByHour
};
