const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const { extractMapsPlaceKey, buildKnownPlaceKeys } = require('../src/domain/leadDedup');
const { collectPlaceEntries } = require('../src/scraper/mapsBrowser');

function createMockMapsPage(batches, { endTextOnBatch = -1 } = {}) {
  let scrollIndex = 0;

  return {
    async $$eval(_selector, mapper) {
      const current = [];
      const limit = Math.min(scrollIndex + 1, batches.length);
      for (let i = 0; i < limit; i++) {
        current.push(...batches[i]);
      }
      const fakeAnchors = current.map((item) => ({
        href: item.href,
        innerText: item.label,
        getAttribute(attr) {
          return attr === 'aria-label' ? item.label : null;
        }
      }));
      return mapper(fakeAnchors);
    },
    async evaluate(_fn) {
      if (endTextOnBatch >= 0 && scrollIndex >= endTextOnBatch) {
        return { scrolled: false, endReached: true };
      }
      if (scrollIndex < batches.length - 1) {
        scrollIndex += 1;
        return { scrolled: true, endReached: false };
      }
      return { scrolled: true, endReached: false };
    }
  };
}

describe('deduplicación previa y relleno de meta en scraping', () => {
  it('extrae placeKey desde URLs de Google Maps y construye set de conocidos incluyendo sedes', () => {
    const urlA = 'https://www.google.com/maps/place/Clinica+A/@4.6,-74.0!1s0x8e3f9a111:0xabc!8m2';
    const urlB = 'https://www.google.com/maps/place/Clinica+B/@4.6,-74.0!1s0x8e3f9a222:0xdef!8m2';

    assert.equal(extractMapsPlaceKey(urlA), 'place_0x8e3f9a111:0xabc');
    assert.equal(extractMapsPlaceKey('https://example.com'), '');

    const known = buildKnownPlaceKeys([
      {
        dedupKey: 'place_0x8e3f9a111:0xabc',
        mapsUrl: urlA,
        branches: [{ mapsUrl: urlB }]
      }
    ]);

    assert.equal(known.has('place_0x8e3f9a111:0xabc'), true);
    assert.equal(known.has(urlA), true);
    assert.equal(known.has('place_0x8e3f9a222:0xdef'), true);
    assert.equal(known.has(urlB), true);
  });

  it('omite los 2 repetidos iniciales, sigue haciendo scroll y completa los 15 nuevos solicitados', async () => {
    const allItems = [];
    for (let i = 1; i <= 25; i++) {
      allItems.push({
        href: `https://www.google.com/maps/place/Negocio+${i}/@4.6,-74.0!1s0x8e3f:0x${i}!8m2`,
        label: `Negocio ${i}`
      });
    }

    const batches = [
      allItems.slice(0, 5),
      allItems.slice(5, 10),
      allItems.slice(10, 15),
      allItems.slice(15, 20),
      allItems.slice(20, 25)
    ];

    const knownKeys = buildKnownPlaceKeys([
      { dedupKey: 'place_0x8e3f:0x1', mapsUrl: allItems[0].href },
      { dedupKey: 'place_0x8e3f:0x2', mapsUrl: allItems[1].href }
    ]);

    const mockPage = createMockMapsPage(batches);
    const discovery = await collectPlaceEntries(mockPage, {
      maxResults: 15,
      reserveCount: 0,
      shouldSkipUrl: (href) => {
        const k = extractMapsPlaceKey(href);
        return (k && knownKeys.has(k)) || knownKeys.has(href);
      }
    });

    assert.equal(discovery.skippedExisting, 2);
    assert.equal(discovery.entries.length, 15);
    assert.equal(discovery.entries[0][1], 'Negocio 3');
    assert.equal(discovery.entries[14][1], 'Negocio 17');
  });

  it('no se estanca aunque una tanda completa solo traiga repetidos y respeta fin de lista', async () => {
    const batches = [
      [
        { href: 'https://www.google.com/maps/place/Dup1/@4.6,-74.0!1s0x1:0x1!8m2', label: 'Dup 1' },
        { href: 'https://www.google.com/maps/place/Dup2/@4.6,-74.0!1s0x1:0x2!8m2', label: 'Dup 2' }
      ],
      [
        { href: 'https://www.google.com/maps/place/Dup3/@4.6,-74.0!1s0x1:0x3!8m2', label: 'Dup 3' },
        { href: 'https://www.google.com/maps/place/Dup4/@4.6,-74.0!1s0x1:0x4!8m2', label: 'Dup 4' }
      ],
      [
        { href: 'https://www.google.com/maps/place/Nuevo1/@4.6,-74.0!1s0x2:0x1!8m2', label: 'Nuevo 1' },
        { href: 'https://www.google.com/maps/place/Nuevo2/@4.6,-74.0!1s0x2:0x2!8m2', label: 'Nuevo 2' }
      ]
    ];

    const knownKeys = buildKnownPlaceKeys([
      { dedupKey: 'place_0x1:0x1' },
      { dedupKey: 'place_0x1:0x2' },
      { dedupKey: 'place_0x1:0x3' },
      { dedupKey: 'place_0x1:0x4' }
    ]);

    const mockPage = createMockMapsPage(batches, { endTextOnBatch: 2 });
    const discovery = await collectPlaceEntries(mockPage, {
      maxResults: 5,
      reserveCount: 2,
      shouldSkipUrl: (href) => knownKeys.has(extractMapsPlaceKey(href))
    });

    assert.equal(discovery.skippedExisting, 4);
    assert.equal(discovery.entries.length, 2);
    assert.equal(discovery.reachedEnd, true);
  });
});
