const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  SCORER_VERSION,
  cleanBusinessName,
  extractLocalZone,
  analyzeMapsProfile,
  analyzeSectorContext,
  scoreAndBuildPitch
} = require('../src/scraper/leadScorer');

describe('leadScorer - normalización y contexto', () => {
  it('limpia sufijos legales, pipes y normaliza mayúsculas', () => {
    assert.equal(cleanBusinessName('CLINICA SONRISA PERFECTA S.A.S.'), 'Clinica Sonrisa Perfecta');
    assert.equal(
      cleanBusinessName('Dra. Laura Gómez | Odontología Estética Bogotá'),
      'Dra. Laura Gómez'
    );
    assert.equal(cleanBusinessName('CONSULTORIO DR. PÉREZ SST'), 'Consultorio Dr. Pérez SST');
    assert.equal(cleanBusinessName(''), 'su negocio');
  });

  it('extrae localidad desde dirección y evita duplicarla si ya está en el nombre', () => {
    const suba = extractLocalZone('Bogotá', 'Cl. 145 # 92-10, Suba, Bogotá', 'Clínica Dental Norte');
    assert.equal(suba.locality, 'Suba');
    assert.equal(suba.locationPhrase, 'en Suba');

    const dedup = extractLocalZone('Bogotá', 'Cl. 50 # 8-27, Chapinero, Bogotá', 'Odontología Chapinero');
    assert.equal(dedup.locationPhrase, 'aquí en Bogotá');

    const inCity = extractLocalZone('Bogotá', 'Cra. 7 # 10-20, Bogotá', 'Bufete Bogotá');
    assert.equal(inCity.locationPhrase, '');
  });

  it('identifica audiencia y metas según el sector', () => {
    const dental = analyzeSectorContext('Clínica dental', 'OdontoPlus');
    assert.equal(dental.sectorKey, 'salud');
    assert.equal(dental.audience, 'pacientes');

    const legal = analyzeSectorContext('Abogado penalista', 'Bufete Legal');
    assert.equal(legal.sectorKey, 'legal');
    assert.equal(legal.audience, 'clientes');
  });
});

describe('leadScorer - perfilado de Google Maps', () => {
  it('clasifica correctamente NO_MAPS, NO_REVIEWS, calificación baja y niveles de reseñas', () => {
    const noMaps = analyzeMapsProfile({ mapsUrl: '', searchQuery: 'Auditoría Manual', rating: 4.5, reviewsCount: 10 });
    assert.equal(noMaps.tier, 'NO_MAPS');
    assert.equal(noMaps.isMapsLead, false);

    const noRev = analyzeMapsProfile({ mapsUrl: 'https://maps.google.com/a', rating: 0, reviewsCount: 0 });
    assert.equal(noRev.tier, 'NO_REVIEWS');

    const oneRev = analyzeMapsProfile({ mapsUrl: 'https://maps.google.com/b', rating: 4.0, reviewsCount: 1 });
    assert.equal(oneRev.tier, 'FEW_MID');
    assert.equal(oneRev.reviewsLabel, '1 reseña');
    assert.ok(!oneRev.mapsPhrase.includes('1 reseñas'));

    const fewHigh = analyzeMapsProfile({ mapsUrl: 'https://maps.google.com/c', rating: 5.0, reviewsCount: 3 });
    assert.equal(fewHigh.tier, 'FEW_HIGH');

    const lowMany = analyzeMapsProfile({ mapsUrl: 'https://maps.google.com/d', rating: 2.8, reviewsCount: 76 });
    assert.equal(lowMany.tier, 'LOW_RATING_MANY');
    assert.equal(lowMany.isPositiveReputation, false);

    const megaHigh = analyzeMapsProfile({ mapsUrl: 'https://maps.google.com/e', rating: 4.9, reviewsCount: 230 });
    assert.equal(megaHigh.tier, 'MEGA_HIGH');
    assert.equal(megaHigh.isPositiveReputation, true);
  });
});

describe('leadScorer - scoring y generación de pitches', () => {
  const baseLead = {
    name: 'ODONTOLOGÍA INTEGRAL S.A.S.',
    category: 'Clínica dental',
    city: 'Bogotá',
    address: 'Cra. 15 # 122-10, Usaquén, Bogotá',
    phone: '3101234567',
    mapsUrl: 'https://www.google.com/maps/place/test',
    searchQuery: 'Clínica dental'
  };

  const cases = [
    {
      name: 'NO_WEBSITE',
      lead: { ...baseLead, rating: 0, reviewsCount: 0, website: '' },
      audit: { urlType: 'NO_WEBSITE', hostname: '', reachable: false, hasValidSsl: false },
      expectedOpp: 'NO_WEBSITE',
      expectedPriority: 'ALTA'
    },
    {
      name: 'SOCIAL_ONLY',
      lead: { ...baseLead, rating: 4.8, reviewsCount: 25, website: 'https://instagram.com/clinica' },
      audit: { urlType: 'SOCIAL_ONLY', hostname: 'instagram.com', reachable: false, hasValidSsl: false },
      expectedOpp: 'SOCIAL_ONLY',
      expectedPriority: 'ALTA'
    },
    {
      name: 'BROKEN_WEB',
      lead: { ...baseLead, rating: 4.9, reviewsCount: 90, website: 'https://clinicacaida.com' },
      audit: { urlType: 'CUSTOM_DOMAIN', hostname: 'clinicacaida.com', reachable: false, hasValidSsl: false, error: 'ENOTFOUND' },
      expectedOpp: 'BROKEN_WEB',
      expectedPriority: 'ALTA'
    },
    {
      name: 'FREE_BUILDER',
      lead: { ...baseLead, rating: 4.7, reviewsCount: 12, website: 'https://clinica.webnode.com.co' },
      audit: { urlType: 'FREE_BUILDER', hostname: 'clinica.webnode.com.co', reachable: true, hasValidSsl: true, hasMxRecords: false, corporateEmails: [] },
      expectedOpp: 'FREE_BUILDER',
      expectedPriority: 'ALTA'
    },
    {
      name: 'NO_SSL',
      lead: { ...baseLead, rating: 4.5, reviewsCount: 40, website: 'http://sinssl.com' },
      audit: { urlType: 'CUSTOM_DOMAIN', hostname: 'sinssl.com', reachable: true, hasValidSsl: false, hasMxRecords: true, corporateEmails: ['info@sinssl.com'], genericEmails: [], hasMobileViewport: true },
      expectedOpp: 'NO_SSL',
      expectedPriority: 'ALTA'
    },
    {
      name: 'GENERIC_EMAIL (con gmail)',
      lead: { ...baseLead, rating: 4.3, reviewsCount: 20, website: 'https://congmail.com' },
      audit: { urlType: 'CUSTOM_DOMAIN', hostname: 'congmail.com', reachable: true, hasValidSsl: true, hasMxRecords: true, corporateEmails: [], genericEmails: ['contacto@gmail.com'], hasMobileViewport: true },
      expectedOpp: 'GENERIC_EMAIL',
      expectedPriority: 'ALTA'
    },
    {
      name: 'GENERIC_EMAIL (sin MX ni correos)',
      lead: { ...baseLead, rating: 2.9, reviewsCount: 45, website: 'https://sinmx.com' },
      audit: { urlType: 'CUSTOM_DOMAIN', hostname: 'sinmx.com', reachable: true, hasValidSsl: true, hasMxRecords: false, corporateEmails: [], genericEmails: [], hasMobileViewport: true },
      expectedOpp: 'GENERIC_EMAIL',
      expectedPriority: 'MEDIA'
    },
    {
      name: 'SUBOPTIMAL_WEB',
      lead: { ...baseLead, rating: 4.6, reviewsCount: 35, website: 'https://lenta.com' },
      audit: { urlType: 'CUSTOM_DOMAIN', hostname: 'lenta.com', reachable: true, hasValidSsl: true, hasMxRecords: true, corporateEmails: ['hola@lenta.com'], genericEmails: [], hasMobileViewport: false, isSlow: true, loadTimeMs: 4200 },
      expectedOpp: 'SUBOPTIMAL_WEB',
      expectedPriority: 'MEDIA'
    },
    {
      name: 'OPTIMIZED_OR_AUTOMATION',
      lead: { ...baseLead, rating: 4.9, reviewsCount: 160, website: 'https://optima.com' },
      audit: { urlType: 'CUSTOM_DOMAIN', hostname: 'optima.com', reachable: true, hasValidSsl: true, hasMxRecords: true, corporateEmails: ['hola@optima.com'], genericEmails: [], hasMobileViewport: true, isSlow: false, hasWhatsappWidget: false },
      expectedOpp: 'OPTIMIZED_OR_AUTOMATION',
      expectedPriority: 'BAJA'
    }
  ];

  for (const tc of cases) {
    it(`genera score, prioridad y textos limpios para ${tc.name}`, () => {
      const result = scoreAndBuildPitch(tc.lead, tc.audit);
      assert.equal(result.scorerVersion, SCORER_VERSION);
      assert.equal(result.primaryOpportunity, tc.expectedOpp);
      assert.equal(result.priority, tc.expectedPriority);
      assert.ok(result.score >= 5 && result.score <= 99);
      assert.ok(result.whatsappUrl.startsWith('https://wa.me/573101234567?text='));

      const { stage1, stage2, stage3, stage4 } = result.pitches.cadence;
      assert.match(stage1, /^Hola,\s+(buenos días|buenas tardes|buenas noches)\./i);
      assert.match(stage2, /^Hola(?: de nuevo)?,\s+(buenos días|buenas tardes|buenas noches)\./i);

      const allTexts = [
        stage1,
        stage2,
        stage3,
        stage4,
        result.pitches.emailSubject,
        result.pitches.emailBody,
        ...Object.values(result.pitches.replies)
      ];
      for (const txt of allTexts) {
        assert.ok(!/correo de correo gratuito/i.test(txt));
        assert.ok(!/\b1 reseñas\b/i.test(txt));
        assert.ok(!/  +/.test(txt));
        assert.ok(!/\b(undefined|NaN)\b/.test(txt));
      }

      if (tc.lead.reviewsCount === 0 || tc.lead.rating < 3.8) {
        for (const txt of [stage1, stage2, stage3]) {
          assert.ok(!/(buenas calificaciones|buenas referencias|buena reputación|bien valorados)/i.test(txt));
        }
      }
    });
  }

  it('incluye tarifas y planes oficiales de correo corporativo para GENERIC_EMAIL y referencia para NO_WEBSITE', () => {
    const genericRes = scoreAndBuildPitch(
      { ...baseLead, rating: 4.5, reviewsCount: 30, website: 'https://empresa-gmail.com' },
      {
        urlType: 'CUSTOM_DOMAIN',
        hostname: 'empresa-gmail.com',
        reachable: true,
        hasValidSsl: true,
        hasMxRecords: true,
        corporateEmails: [],
        genericEmails: ['contacto@gmail.com'],
        hasMobileViewport: true
      }
    );

    assert.match(genericRes.recommendedPlan, /\$39\.000/);
    assert.match(genericRes.recommendedPlan, /\$69\.000/);
    assert.match(genericRes.recommendedPlan, /\$180\.000/);

    const priceReply = genericRes.pitches.replies.precio;
    for (const token of [
      'Plan Profesional',
      'Plan Empresa',
      'Plan Corporativo',
      'Configuración Arranque',
      '$39.000',
      '$45.000',
      '$69.000',
      '$79.000',
      '$220.000',
      '$180.000'
    ]) {
      assert.ok(priceReply.includes(token), `Falta "${token}" en replies.precio de GENERIC_EMAIL`);
    }
    assert.ok(genericRes.pitches.replies.info.includes('ivia.ingversia.com/correo-corporativo'));

    const noWebRes = scoreAndBuildPitch(
      { ...baseLead, rating: 4.7, reviewsCount: 18, website: '' },
      { urlType: 'NO_WEBSITE', hostname: '', reachable: false, hasValidSsl: false }
    );
    const webPrice = noWebRes.pitches.replies.precio;
    for (const token of ['$89.000', '$149.000', '$189.000', '$39.000', '$180.000']) {
      assert.ok(webPrice.includes(token), `Falta "${token}" en replies.precio de NO_WEBSITE`);
    }
  });
});
