const { auditBusinessWebsite } = require('../domain/auditor/websiteAuditor');
const { scoreAndBuildPitch } = require('../domain/scoring/leadScorer');
const { upsertLead } = require('../services/leadService');
const { loadLeads } = require('../storage/repositories/leadsRepo');
const { extractMapsPlaceKey, buildKnownPlaceKeys } = require('../domain/leadDedup');
const { loadProgress, saveProgress } = require('../storage/repositories/progressRepo');
const { logMessage } = require('../storage/logger');
const {
  sleep,
  randomDelay,
  launchChromium,
  dismissConsentBanner,
  collectPlaceEntries,
  extractPlaceDetails
} = require('./mapsBrowser');

let activeJob = {
  running: false,
  stopRequested: false,
  phase: 'idle',
  query: '',
  location: '',
  totalTarget: 0,
  effectiveTarget: 0,
  processed: 0,
  foundCount: 0,
  newCount: 0,
  duplicatesCount: 0,
  discoveredNew: 0,
  currentBusiness: '',
  lastSummary: null,
  startedAt: null,
  startedBy: null
};

function getJobStatus() {
  return { ...activeJob };
}

function requestStopJob() {
  if (activeJob.running) {
    activeJob.stopRequested = true;
    return true;
  }
  return false;
}

/**
 * Ejecuta el pipeline completo:
 * 1. Búsqueda en Google Maps con Playwright Chromium (100% gratis)
 * 2. Extracción de teléfono, web, dirección, rating, reseñas
 * 3. Auditoría profunda de sitio web + SSL + DNS MX + extracción de correos y WhatsApp
 * 4. Calificación IVIA Lead Score + generación de pitch de WhatsApp/Email
 * 5. Guardado incremental con soporte de --resume y compensación automática de duplicados
 */
async function runLeadPipeline(options = {}, onEvent = null) {
  if (activeJob.running) {
    throw new Error('Ya hay una búsqueda en ejecución. Detén la actual o espera a que finalice.');
  }

  const query = (options.query || 'Empresas').trim();
  const location = (options.location || 'Bogotá, Colombia').trim();
  const maxResults = Math.max(1, Math.min(200, Number(options.maxResults) || 20));
  const auditWebsites = options.auditWebsites !== false;
  const headless = process.env.FORCE_HEADLESS === 'true' ? true : options.headless !== false;
  const resume = Boolean(options.resume);
  const actor = options.actor || null;
  const ipAddress = options.ipAddress || null;

  const searchQuery = `${query} en ${location}`;

  activeJob = {
    running: true,
    stopRequested: false,
    phase: 'discovering',
    query,
    location,
    totalTarget: maxResults,
    effectiveTarget: maxResults,
    processed: 0,
    foundCount: 0,
    newCount: 0,
    duplicatesCount: 0,
    discoveredNew: 0,
    currentBusiness: '',
    lastSummary: null,
    startedAt: new Date().toISOString(),
    startedBy: actor
      ? {
          id: actor.id || null,
          username: actor.username || 'sistema',
          fullName: actor.fullName || actor.username || 'Sistema'
        }
      : null
  };

  const emit = (payload) => {
    if (typeof onEvent === 'function') {
      try {
        onEvent(payload);
      } catch (_) {}
    }
  };

  let progress = loadProgress();
  if (!resume || progress.query !== query || progress.location !== location) {
    progress = {
      query,
      location,
      completedUrls: [],
      lastIndex: 0,
      status: 'running'
    };
    saveProgress(progress);
  } else {
    logMessage(
      'info',
      `Reanudando búsqueda previa para "${searchQuery}" (${progress.completedUrls.length} ya procesados)`,
      emit
    );
  }

  const knownKeys = buildKnownPlaceKeys(loadLeads());
  const shouldSkipUrl = (href) => {
    const cleanHref = String(href || '').trim();
    if (!cleanHref) return true;
    const placeKey = extractMapsPlaceKey(cleanHref);
    if ((placeKey && knownKeys.has(placeKey)) || knownKeys.has(cleanHref)) {
      return true;
    }
    if (resume && progress.completedUrls.includes(cleanHref)) {
      return true;
    }
    return false;
  };

  let browser = null;
  const results = [];

  try {
    logMessage(
      'info',
      `Iniciando navegador Playwright para buscar: "${searchQuery}" (Meta: ${maxResults} prospectos nuevos)`,
      emit
    );
    emit({ type: 'status', status: 'running', job: getJobStatus() });

    browser = await launchChromium(headless);
    const context = await browser.newContext({
      locale: 'es-CO',
      viewport: { width: 1366, height: 860 },
      userAgent:
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
    });

    const page = await context.newPage();
    const mapsSearchUrl = `https://www.google.com/maps/search/${encodeURIComponent(searchQuery)}?hl=es`;

    await page.goto(mapsSearchUrl, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await dismissConsentBanner(page);
    await page.waitForSelector('a[href*="/maps/place/"], h1.DUwDvf', { timeout: 25000 }).catch(() => {});
    await sleep(1800);

    logMessage('info', 'Explorando listado de Google Maps y omitiendo negocios repetidos...', emit);

    const reserveCount = Math.min(20, Math.max(6, Math.ceil(maxResults * 0.5)));
    const discovery = await collectPlaceEntries(page, {
      maxResults,
      reserveCount,
      shouldSkipUrl,
      shouldStop: () => activeJob.stopRequested,
      onDiscover: (foundNew, target, skipped) => {
        activeJob.discoveredNew = foundNew;
        activeJob.duplicatesCount = skipped;
        emit({ type: 'status', status: 'running', job: getJobStatus() });
        const skipTxt = skipped > 0 ? ` (${skipped} ya estaban en base)` : '';
        logMessage('info', `Descubiertos ${foundNew} / ${target} negocios nuevos en la zona${skipTxt}...`, emit);
      }
    });

    const placeEntries = discovery.entries;
    activeJob.phase = 'auditing';
    activeJob.foundCount = placeEntries.length;
    activeJob.discoveredNew = Math.min(maxResults, placeEntries.length);
    activeJob.duplicatesCount = discovery.skippedExisting;
    activeJob.effectiveTarget = Math.min(maxResults, placeEntries.length);

    logMessage(
      'info',
      `Se seleccionaron ${placeEntries.length} negocios candidatos (${discovery.skippedExisting} ya existentes omitidos). Meta: ${activeJob.effectiveTarget} prospectos nuevos.`,
      emit
    );
    emit({ type: 'status', status: 'running', job: getJobStatus() });

    for (let i = 0; i < placeEntries.length && activeJob.newCount < maxResults; i++) {
      if (activeJob.stopRequested) {
        logMessage('warn', 'Búsqueda detenida manualmente por el usuario.', emit);
        break;
      }

      const [placeUrl, fallbackName] = placeEntries[i];
      if (resume && progress.completedUrls.includes(placeUrl)) {
        activeJob.processed = i + 1;
        continue;
      }

      try {
        const details = await extractPlaceDetails(page, placeUrl);
        const bizName = details.name || fallbackName || `Negocio #${i + 1}`;
        activeJob.currentBusiness = bizName;
        emit({ type: 'status', status: 'running', job: getJobStatus() });

        logMessage(
          'info',
          `[${activeJob.newCount + 1}/${activeJob.effectiveTarget} nuevos] Analizando: ${bizName} (${details.website ? 'Con enlace web' : 'SIN WEB'})`,
          emit
        );

        const audit = auditWebsites
          ? await auditBusinessWebsite(details.website)
          : { urlType: details.website ? 'CUSTOM_DOMAIN' : 'NO_WEBSITE', normalizedUrl: details.website };

        const rawLead = {
          name: bizName,
          category: details.category || query,
          searchQuery: query,
          city: location,
          address: details.address || location,
          phone: details.phone || '',
          website: details.website || '',
          rating: details.rating || 0,
          reviewsCount: details.reviewsCount || 0,
          mapsUrl: placeUrl
        };

        const scored = scoreAndBuildPitch(rawLead, audit);
        const fullLead = {
          ...rawLead,
          ...scored,
          audit
        };

        const { lead: savedLead, isNew, auditChange, mergedBranch } = upsertLead(fullLead, {
          source: 'scrape',
          markUnread: true,
          actor,
          ipAddress
        });

        const placeKey = extractMapsPlaceKey(placeUrl);
        if (placeKey) knownKeys.add(placeKey);
        knownKeys.add(String(placeUrl).trim());

        if (isNew) {
          activeJob.newCount += 1;
          results.push(savedLead);
        } else {
          activeJob.duplicatesCount += 1;
          const remainingCandidates = placeEntries.length - (i + 1);
          activeJob.effectiveTarget = Math.min(maxResults, activeJob.newCount + remainingCandidates);
        }

        if (mergedBranch) {
          logMessage(
            'info',
            `   ↳ Otra sede de "${savedLead.name}" consolidada (${1 + (savedLead.branches?.length || 0)} sedes en total). Buscando otro negocio para completar la meta...`,
            emit
          );
        } else if (!isNew && auditChange) {
          const level = auditChange.kind === 'worsened' ? 'warn' : 'info';
          const prefix =
            auditChange.kind === 'worsened'
              ? '🔔 CAMBIO (Oportunidad ↑)'
              : auditChange.kind === 'improved'
              ? '📉 CAMBIO (Mejoró)'
              : '🔄 CAMBIO';
          logMessage(level, `${prefix} en ${savedLead.name}: ${auditChange.summary}`, emit);
        } else if (!isNew) {
          logMessage(
            'info',
            `   ↳ "${savedLead.name}" ya existía en base local. Continuamos buscando otro negocio nuevo...`,
            emit
          );
        }

        progress.completedUrls.push(placeUrl);
        progress.lastIndex = i;
        saveProgress(progress);

        activeJob.processed = i + 1;
        emit({
          type: 'lead',
          lead: savedLead,
          isNew,
          auditChange: auditChange || null,
          job: getJobStatus()
        });

        if (activeJob.newCount >= maxResults) {
          break;
        }

        await randomDelay(800, 1700);
      } catch (itemErr) {
        logMessage('warn', `Error procesando ficha #${i + 1}: ${itemErr.message}`, emit);
        activeJob.processed = i + 1;
      }
    }

    progress.status = activeJob.stopRequested ? 'stopped' : 'completed';
    saveProgress(progress);

    const summary = {
      query,
      location,
      requested: maxResults,
      newCount: activeJob.newCount,
      duplicatesCount: activeJob.duplicatesCount,
      processed: activeJob.processed,
      stopped: activeJob.stopRequested,
      exhaustedMaps: !activeJob.stopRequested && activeJob.newCount < maxResults
    };
    activeJob.phase = activeJob.stopRequested ? 'stopped' : 'completed';
    activeJob.currentBusiness = '';
    activeJob.lastSummary = summary;

    emit({ type: 'scrape_completed', summary, job: getJobStatus() });

    logMessage(
      'info',
      `Proceso finalizado: ${summary.newCount} prospectos nuevos guardados (${summary.duplicatesCount} repetidos omitidos).`,
      emit
    );

    return results;
  } finally {
    if (browser) {
      await browser.close().catch(() => {});
    }
    activeJob.running = false;
    activeJob.phase = 'idle';
    activeJob.currentBusiness = '';
    activeJob.startedBy = null;
    emit({ type: 'status', status: 'idle', job: getJobStatus() });
  }
}

module.exports = {
  runLeadPipeline,
  getJobStatus,
  requestStopJob
};
