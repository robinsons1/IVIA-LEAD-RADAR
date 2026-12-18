const { chromium } = require('playwright');

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function randomDelay(minMs = 900, maxMs = 2100) {
  const delta = Math.floor(Math.random() * (maxMs - minMs + 1)) + minMs;
  return sleep(delta);
}

async function launchChromium(headless = true) {
  const launchArgs = [
    '--disable-blink-features=AutomationControlled',
    '--no-sandbox',
    '--disable-dev-shm-usage',
    '--disable-gpu',
    '--disable-extensions',
    '--disable-background-networking',
    '--disable-default-apps',
    '--no-first-run'
  ];
  try {
    return await chromium.launch({ headless, args: launchArgs });
  } catch (_) {
    try {
      return await chromium.launch({ channel: 'chrome', headless, args: launchArgs });
    } catch (__) {
      return await chromium.launch({ channel: 'msedge', headless, args: launchArgs });
    }
  }
}

async function dismissConsentBanner(page) {
  try {
    const acceptBtn = page.locator('button:has-text("Aceptar todo"), button:has-text("Accept all")').first();
    if (await acceptBtn.isVisible({ timeout: 2500 })) {
      await acceptBtn.click();
      await sleep(1000);
    }
  } catch (_) {}
}

async function collectPlaceEntries(
  page,
  { maxResults, reserveCount = 0, shouldSkipUrl = null, shouldStop = () => false, onDiscover = null }
) {
  const desiredCount = Math.max(1, Number(maxResults) || 1) + Math.max(0, Number(reserveCount) || 0);
  const maxSeenLimit = Math.max(300, (Number(maxResults) || 1) * 8);
  const maxStagnantScrolls = 8;

  const collectedPlaces = new Map();
  const seenAll = new Set();
  let skippedExisting = 0;
  let stagnantScrolls = 0;
  let reachedEnd = false;

  while (collectedPlaces.size < desiredCount && stagnantScrolls < maxStagnantScrolls && !shouldStop()) {
    const items = await page.$$eval('a[href*="/maps/place/"]', (anchors) =>
      anchors.map((a) => ({
        href: a.href,
        label: a.getAttribute('aria-label') || a.innerText || ''
      }))
    );

    const prevSeenAllSize = seenAll.size;
    const prevCollected = collectedPlaces.size;
    const prevSkipped = skippedExisting;

    for (const item of items) {
      if (!item.href || seenAll.has(item.href)) continue;
      seenAll.add(item.href);

      if (typeof shouldSkipUrl === 'function' && shouldSkipUrl(item.href)) {
        skippedExisting += 1;
        continue;
      }

      collectedPlaces.set(item.href, (item.label || '').trim());
    }

    if (collectedPlaces.size !== prevCollected || skippedExisting !== prevSkipped) {
      if (typeof onDiscover === 'function') {
        onDiscover(Math.min(collectedPlaces.size, maxResults), maxResults, skippedExisting);
      }
    }

    if (collectedPlaces.size >= desiredCount || seenAll.size >= maxSeenLimit) break;

    if (seenAll.size === prevSeenAllSize) {
      stagnantScrolls += 1;
    } else {
      stagnantScrolls = 0;
    }

    const scrollResult = await page.evaluate(() => {
      const feed = document.querySelector('div[role="feed"]');
      if (!feed) return { scrolled: false, endReached: false };
      const endText = (feed.innerText || '').toLowerCase();
      const endReached =
        endText.includes('has llegado al final de la lista') ||
        endText.includes('reached the end of the list');
      if (endReached) return { scrolled: false, endReached: true };
      feed.scrollBy(0, 900);
      return { scrolled: true, endReached: false };
    });

    if (scrollResult.endReached) {
      reachedEnd = true;
      break;
    }
    if (!scrollResult.scrolled) break;
    await sleep(1300);
  }

  return {
    entries: [...collectedPlaces.entries()].slice(0, desiredCount),
    skippedExisting,
    reachedEnd
  };
}

async function extractPlaceDetails(page, placeUrl) {
  await page.goto(placeUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForSelector('h1.DUwDvf', { timeout: 10000 }).catch(() => {});
  await sleep(900);

  return page.evaluate(() => {
    const getText = (sel) => {
      const el = document.querySelector(sel);
      return el ? el.textContent.trim() : '';
    };

    const name = getText('h1.DUwDvf');
    const category = getText('button.DkEaL') || getText('span.DkEaL');

    let rating = 0;
    const ratingText = getText('div.F7nice span[aria-hidden="true"]');
    if (ratingText) {
      rating = parseFloat(ratingText.replace(',', '.')) || 0;
    }

    let reviewsCount = 0;
    const reviewEl = document.querySelector(
      'div.F7nice span[aria-label*="reseña"], div.F7nice span[aria-label*="opiniones"], div.F7nice span[aria-label*="review"]'
    );
    if (reviewEl) {
      const aria = reviewEl.getAttribute('aria-label') || reviewEl.textContent || '';
      const digits = aria.replace(/\D/g, '');
      if (digits) reviewsCount = parseInt(digits, 10) || 0;
    }

    let address = '';
    const addrBtn = document.querySelector('button[data-item-id="address"]');
    if (addrBtn) {
      address = (addrBtn.getAttribute('aria-label') || addrBtn.textContent || '')
        .replace(/^Dirección:\s*/i, '')
        .trim();
    }

    let phone = '';
    const phoneBtn = document.querySelector('button[data-item-id^="phone:tel:"]');
    if (phoneBtn) {
      const dataId = phoneBtn.getAttribute('data-item-id') || '';
      phone = dataId.replace(/^phone:tel:/i, '').trim();
      if (!phone) {
        phone = (phoneBtn.getAttribute('aria-label') || phoneBtn.textContent || '')
          .replace(/^Teléfono:\s*/i, '')
          .trim();
      }
    }

    let website = '';
    const webLink = document.querySelector('a[data-item-id="authority"]');
    if (webLink) {
      website = webLink.getAttribute('href') || '';
    }

    return { name, category, rating, reviewsCount, address, phone, website };
  });
}

module.exports = {
  sleep,
  randomDelay,
  launchChromium,
  dismissConsentBanner,
  collectPlaceEntries,
  extractPlaceDetails
};
