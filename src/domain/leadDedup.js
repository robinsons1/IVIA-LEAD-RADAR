const { normalizeColombianPhone } = require('./phone');
const {
  classifyWebsiteUrl,
  FREE_BUILDER_DOMAINS,
  SHORTENER_DOMAINS,
  SOCIAL_DOMAINS
} = require('./auditor/urlClassifier');

function generateLeadKey(lead) {
  const normName = (lead.name || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '');
  const normPhone = (lead.phoneClean || '').slice(-7);
  if (lead.mapsUrl && lead.mapsUrl.includes('/maps/place/')) {
    const placeMatch = lead.mapsUrl.match(/!1s([^!]+)/);
    if (placeMatch) return `place_${placeMatch[1]}`;
  }
  return `key_${normName}_${normPhone || (lead.address || '').slice(0, 12).replace(/\W/g, '')}`;
}

function normalizeNameForDedup(name) {
  return String(name || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '');
}

function getPhoneTail(lead) {
  const clean =
    lead?.phoneClean || normalizeColombianPhone(lead?.phone || '').clean || '';
  return String(clean).slice(-7);
}

function getCustomDomainDedupKey(lead) {
  if (!lead) return '';

  let urlType = lead.audit?.urlType || '';
  let hostname = (lead.audit?.hostname || '').toLowerCase().replace(/^www\./, '');

  if ((!urlType || !hostname) && lead.website) {
    const classified = classifyWebsiteUrl(lead.website);
    urlType = classified.type;
    hostname = (classified.hostname || '').toLowerCase().replace(/^www\./, '');
  }

  if (urlType !== 'CUSTOM_DOMAIN' || !hostname) return '';

  const isExcluded = (list) =>
    Array.isArray(list) && list.some((d) => hostname === d || hostname.endsWith('.' + d));

  if (
    isExcluded(SHORTENER_DOMAINS) ||
    isExcluded(SOCIAL_DOMAINS) ||
    isExcluded(FREE_BUILDER_DOMAINS)
  ) {
    return '';
  }

  return hostname;
}

function buildBranchEntry(lead) {
  if (!lead) return null;
  const address = String(lead.address || '').trim();
  const phone = String(lead.phone || '').trim();
  const mapsUrl = String(lead.mapsUrl || '').trim();
  if (!address && !phone && !mapsUrl) return null;
  return {
    address,
    phone,
    reviewsCount: Number(lead.reviewsCount) || 0,
    rating: Number(lead.rating) || 0,
    mapsUrl
  };
}

function mergeBranchesLists(primaryLead, candidateBranches) {
  const primaryMaps = String(primaryLead?.mapsUrl || '').trim();
  const primaryAddr = String(primaryLead?.address || '').trim().toLowerCase();
  const byKey = new Map();

  for (const raw of candidateBranches || []) {
    if (!raw) continue;
    const entry = {
      address: String(raw.address || '').trim(),
      phone: String(raw.phone || '').trim(),
      reviewsCount: Number(raw.reviewsCount) || 0,
      rating: Number(raw.rating) || 0,
      mapsUrl: String(raw.mapsUrl || '').trim()
    };
    if (!entry.address && !entry.mapsUrl && !entry.phone) continue;

    const isSameAsPrimary =
      (primaryMaps && entry.mapsUrl && entry.mapsUrl === primaryMaps) ||
      (!entry.mapsUrl && primaryAddr && entry.address.toLowerCase() === primaryAddr);
    if (isSameAsPrimary) continue;

    const key = entry.mapsUrl || entry.address.toLowerCase();
    const prev = byKey.get(key);
    if (!prev || entry.reviewsCount > prev.reviewsCount) {
      byKey.set(key, entry);
    }
  }

  return [...byKey.values()]
    .sort((a, b) => (b.reviewsCount || 0) - (a.reviewsCount || 0))
    .slice(0, 10);
}

module.exports = {
  generateLeadKey,
  normalizeNameForDedup,
  getPhoneTail,
  getCustomDomainDedupKey,
  buildBranchEntry,
  mergeBranchesLists
};
