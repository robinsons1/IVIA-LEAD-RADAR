const {
  cleanBusinessName,
  cleanZone,
  extractLocalZone,
  getGreetingByHour
} = require('./businessNormalizer');
const {
  formatPlatformLabel,
  getGenericEmailProviderLabel,
  formatSecondsFromMs,
  describeBrokenWebSymptom,
  analyzeMapsProfile,
  analyzeSectorContext
} = require('./mapsProfiler');

function buildStage1Content({ opp, cleanName, greeting, profile, sector, audit, domain, loc }) {
  if (opp === 'BROKEN_WEB') {
    const symptom = describeBrokenWebSymptom(audit);
    let stage1 = '';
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
    return {
      stage1,
      findingShort: 'corregir el enlace caído en Google',
      emailSubject: `Aviso: el enlace web de ${cleanName} aparece caído en Google`
    };
  }

  if (opp === 'NO_WEBSITE') {
    let stage1 = '';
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
    return {
      stage1,
      findingShort: 'montar su página web propia',
      emailSubject: `Consulta sobre la ficha de ${cleanName} en Google Maps`
    };
  }

  if (opp === 'SOCIAL_ONLY') {
    const channel = formatPlatformLabel(audit?.hostname);
    let stage1 = '';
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
    return {
      stage1,
      findingShort: 'tener su página web propia',
      emailSubject: `Consulta sobre el enlace de ${cleanName} en Google Maps`
    };
  }

  if (opp === 'FREE_BUILDER') {
    const platform = formatPlatformLabel(audit?.hostname);
    const hasCorpMail = Boolean(audit?.hasMxRecords) || (audit?.corporateEmails?.length || 0) > 0;
    const mailDetail = hasCorpMail ? '' : ' y sin correo corporativo';
    let stage1 = '';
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
    return {
      stage1,
      findingShort: 'pasar su web a dominio propio (.com)',
      emailSubject: `Consulta sobre la web de ${cleanName}`
    };
  }

  if (opp === 'NO_SSL') {
    const intro = !profile.isMapsLead
      ? `Entré a la página de ${cleanName} (${domain})`
      : profile.isPositiveReputation
      ? `Vi el perfil de ${cleanName} en Google Maps${loc} (${profile.mapsPhrase}), pero al entrar a su página (${domain})`
      : `Entré a la página de ${cleanName} (${domain}) desde su ficha de Google Maps${loc}`;
    return {
      stage1:
        `Hola, ${greeting}. ${intro} y noté que el navegador muestra una alerta de "Sitio no seguro" a los ${sector.audience} al abrirla.\n\n` +
        `¿Ustedes manejan el mantenimiento de la página o tienen proveedor externo para revisarlo?`,
      findingShort: 'activar el certificado de seguridad (SSL)',
      emailSubject: `Aviso: la web de ${cleanName} muestra alerta de "Sitio no seguro"`
    };
  }

  if (opp === 'GENERIC_EMAIL') {
    const genEmail = audit?.genericEmails?.[0] || '';
    const mapsPrefix = !profile.isMapsLead
      ? `Estuve viendo la página de ${cleanName}`
      : profile.tier === 'NO_REVIEWS' || profile.tier === 'LOW_RATING_FEW'
      ? `Estuve viendo la ficha de ${cleanName} en Google Maps${loc} y entré a su página (${domain})`
      : `Estuve viendo la ficha de ${cleanName} en Google Maps${loc} (${profile.mapsPhrase}) y entré a su página (${domain})`;

    const stage1 = genEmail
      ? `Hola, ${greeting}. ${mapsPrefix}. ` +
        `Se ve muy bien, solo noté que publican un correo de ${getGenericEmailProviderLabel(genEmail)} en lugar de uno con su propio dominio (@${domain}).\n\n` +
        `¿No lo han configurado todavía o prefieren manejarlo así?`
      : `Hola, ${greeting}. ${mapsPrefix}. ` +
        `Se ve muy bien, solo noté que el dominio todavía no tiene buzones corporativos configurados (@${domain}) para atender a sus ${sector.audience}.\n\n` +
        `¿No los han activado todavía o manejan el correo por otro lado?`;

    return {
      stage1,
      findingShort: `configurar correo corporativo (@${domain})`,
      emailSubject: `Consulta rápida sobre el correo de ${cleanName}`
    };
  }

  if (opp === 'SUBOPTIMAL_WEB') {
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

    const intro = !profile.isMapsLead
      ? `Estaba viendo la página de ${cleanName} (${domain})`
      : profile.isPositiveReputation
      ? `Estaba viendo el perfil de ${cleanName} en Google Maps${loc} (${profile.mapsPhrase}) y entré a su página (${domain})`
      : `Estaba viendo la página de ${cleanName} (${domain}) desde su perfil en Google Maps${loc}`;

    return {
      stage1:
        `Hola, ${greeting}. ${intro}. ` +
        `Se ve muy bien, solo noté un detalle: en el celular le falta ${detail}.\n\n` +
        `¿Ustedes mismos administran la web o alguien externo les hace esos ajustes?`,
      findingShort: `mejorar la ${detail} en su web`,
      emailSubject: `Detalle rápido en la web de ${cleanName}`
    };
  }

  let webNote = 'tienen muy buena presencia digital';
  if (audit?.softErrorWarning) {
    webNote = `su página (${domain}) carga bien, aunque por dentro arroja un error HTTP ${audit.statusCode || 500} que puede frenar el posicionamiento en Google`;
  } else if (audit && audit.reachable && !audit.hasWhatsappWidget) {
    webNote = `tienen su página al día (${domain}), aunque no vi un botón rápido de WhatsApp a primera vista`;
  }

  let stage1 = '';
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

  return {
    stage1,
    findingShort: 'automatizar citas o cotizaciones',
    emailSubject: `Consulta rápida para ${cleanName}`
  };
}

function buildStage2Message({ opp, profile, cleanName, greeting, findingShort }) {
  if (opp === 'BROKEN_WEB' || opp === 'NO_SSL') {
    return (
      `Hola de nuevo, ${greeting}. Te dejo el pantallazo de lo que sale al intentar abrir el enlace de ${cleanName} desde Google, ` +
      `por si el mensaje anterior quedó abajo en el chat.`
    );
  }
  if (opp === 'NO_WEBSITE' && profile.tier === 'NO_REVIEWS') {
    return (
      `Hola, ${greeting}. Te escribo rápido por si el mensaje de hace unos días quedó enterrado. ` +
      `¿Al final sí tienen en el radar montar su web y darle más visibilidad a la ficha de ${cleanName} en Google o por ahora siguen como están?`
    );
  }
  return (
    `Hola, ${greeting}. Te escribo rápido por si el mensaje de hace unos días quedó enterrado. ` +
    `¿Al final sí tienen en el radar ${findingShort} para ${cleanName} este mes o por ahora siguen como están?`
  );
}

function buildQuickReplies({ opp, cleanName, domain, findingShort, sector }) {
  let gracias = '';
  if (opp === 'BROKEN_WEB' || opp === 'NO_SSL') {
    gracias =
      `Con gusto. Sí, justo a eso nos dedicamos aquí en Bogotá (IVIA). ` +
      `Si quieres reviso en 5 minutos si el problema es de servidor, certificado SSL o vencimiento del dominio y te digo exactamente qué pasa, sin costo. ` +
      `¿Prefieres que te cuente por aquí o te llamo 2 minutos mañana?`;
  } else if (opp === 'NO_WEBSITE' || opp === 'SOCIAL_ONLY' || opp === 'FREE_BUILDER') {
    gracias =
      `Con gusto. Justo a eso nos dedicamos aquí en Bogotá (IVIA). ` +
      `Si quieres te armo un borrador rápido sin costo de cómo se vería ${cleanName} con dominio propio y botón a WhatsApp, sin anticipos ni compromisos. ` +
      `¿Prefieres que te lo pase por aquí o conversamos 2 minutos mañana?`;
  } else if (opp === 'GENERIC_EMAIL') {
    gracias =
      `Con gusto. Justo eso lo resolvemos muy rápido en IVIA: ` +
      `dejamos los correos corporativos (@${domain}) calibrados contra spam (SPF, DKIM y DMARC) funcionando en Outlook, Gmail o celular, o en configuración única en Zoho si prefieren sin mensualidades. ` +
      `¿Prefieres que te cuente cómo funciona por aquí o te llamo 2 minutos mañana?`;
  } else {
    gracias =
      `Con gusto. Sí, justo a eso nos dedicamos aquí en Bogotá (IVIA). ` +
      `Si quieres reviso en 5 minutos el detalle técnico de ${cleanName} y te cuento exactamente qué se puede optimizar, sin costo. ` +
      `¿Prefieres que te escriba por aquí o te llamo 2 minutos mañana?`;
  }

  const precio =
    opp === 'GENERIC_EMAIL'
      ? `Para darte el número claro de correo corporativo (sin cláusulas de permanencia y con calibración anti-spam SPF/DKIM/DMARC):\n` +
        `- Plan Profesional (1 o 2 cuentas, 5 GB c/u): $39.000/mes (+ $160.000 activación y dominio pago único) o Anual $45.000/mes ($540.000/año, activación $0 y ahorras $88.000). Compatible con Outlook, Gmail y celular + soporte WhatsApp.\n` +
        `- Plan Empresa (hasta 5 cuentas, 5 GB c/u): $69.000/mes (+ $290.000 activación y dominio pago único) o Anual $79.000/mes ($948.000/año, activación $0 y ahorras $170.000). Incluye calendario/contactos compartidos y soporte prioritario.\n` +
        `- Plan Corporativo (+5 cuentas, 50 GB c/u, marca blanca y respaldo): desde $220.000/mes (facturación anual a medida).\n` +
        `- Configuración Arranque (si ya tienen dominio propio y no quieren mensualidades): $180.000 pago único (hasta 2 cuentas de 5 GB en Zoho Mail, acceso vía Web y App móvil Zoho).\n\n` +
        `Tarifas finales en COP (No Responsable de IVA - RUT Cód. 49). ¿Cuántas cuentas corporativas necesitarían aproximadamente?`
      : `Para darte el número claro de una vez: manejamos planes llave en mano sin permanencia ni anticipos ` +
        `(incluye diseño, dominio, hosting NVMe, SSL, copias de seguridad y soporte).\n` +
        `- Plan Básico: $89.000/mes ($890.000/año) — sitio One-Page + 1 correo corporativo.\n` +
        `- Plan Pro Empresa: $149.000/mes ($1.490.000/año) — sitio multi-página + 3 correos corporativos + 2 cambios/mes.\n` +
        `- Tienda Online: $189.000/mes ($1.890.000/año) — Nequi, PSE y tarjetas con 0% comisiones.\n` +
        `- En Plan Anual quedan 2 meses gratis y setup $0.\n` +
        `- Solo Correo Corporativo: Plan Profesional desde $39.000/mes (o Configuración Arranque $180.000 pago único si ya tienen dominio).\n\n` +
        `Lo mejor es que no pagas nada al inicio: la montamos en ~7 a 8 días hábiles, la pruebas en vivo y solo pagas si la apruebas. ¿Necesitarían también correos corporativos o solo la página?`;

  const info =
    opp === 'GENERIC_EMAIL'
      ? `Claro que sí, en resumen te entregamos correos corporativos oficiales (@${domain}) listos para usar:\n` +
        `• Calibración anti-spam (SPF, DKIM y DMARC) para que las cotizaciones lleguen directo a bandeja de entrada\n` +
        `• Planes administrados desde $39.000/mes: compatibles con Outlook, Gmail, Apple Mail y celular + soporte técnico por WhatsApp\n` +
        `• Opción sin mensualidad (Configuración Arranque $180.000 pago único): si ya tienen dominio, hasta 2 cuentas en Zoho Mail vía Web y App móvil Zoho\n` +
        `• Propiedad de la empresa: los buzones pertenecen al negocio (no a cuentas personales)\n\n` +
        `Puedes ver todos los planes en https://ivia.ingversia.com/correo-corporativo/. Si quieres, revisamos tu dominio actual para ${cleanName} sin compromiso. ¿Te parece?`
      : `Claro que sí, en resumen te entregamos en ~7 a 8 días hábiles:\n` +
        `• Página web rápida adaptada a celular con botón directo a WhatsApp y Google Maps\n` +
        `• Dominio propio (.com / .co) y certificado de seguridad SSL\n` +
        `• Correos corporativos (@tunegocio.com) sin spam (compatibles con Outlook, Gmail o celular)\n` +
        `• Cero anticipos: solo pagas cuando ves el sitio funcionando y lo apruebas (desde $89.000/mes).\n\n` +
        `Puedes ver nuestro trabajo en https://ivia.ingversia.com. Si quieres, esta semana te armo un borrador visual para ${cleanName} sin compromiso. ¿Te parece?`;

  return {
    gracias,
    quien:
      `¡Hola! Soy Robin, de IVIA (Ingversia) aquí en Bogotá. Estaba revisando negocios del sector en Google Maps y vi el caso puntual de ${cleanName} (puntualmente lo de ${findingShort}). ` +
      `No quería mandar publicidad larga sin preguntar: nosotros montamos y administramos páginas web y correos corporativos para negocios locales sin cobrar anticipos ` +
      `(primero ves tu sitio en línea y solo pagas si lo apruebas). ¿Te interesaría ver una propuesta rápida para ${cleanName}?`,
    precio,
    info,
    noAhora:
      `Súper válido, si hoy les funciona bien así está perfecto. ` +
      `Si en algún momento quieren evaluar cómo se vería su página para captar ${sector.audience} que buscan en Google, aquí queda mi contacto sin compromiso. ¡Un saludo!`
  };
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

  const { stage1, findingShort, emailSubject } = buildStage1Content({
    opp,
    cleanName,
    greeting,
    profile,
    sector,
    audit,
    domain,
    loc
  });

  const stage2 = buildStage2Message({ opp, profile, cleanName, greeting, findingShort });

  const stage3 =
    `Hola, ${greeting}. Soy Robin, manejo soluciones web para negocios aquí en Bogotá (IVIA). ` +
    `Como vi que ${cleanName} ${profile.reputationShort} pero le falta ${findingShort}, ` +
    `si les sirve les puedo armar una vista previa rápida sin costo — trabajamos con cero anticipos y solo pagan si les gusta funcionando. ¿Les gustaría verla?`;

  const stage4 =
    `Hola, ${greeting}. Para no ser intenso, dejo el tema hasta aquí. ` +
    `Si más adelante necesitan ayuda con la página web o correos corporativos de ${cleanName}, me escriben por este mismo número con toda confianza. ¡Muchos éxitos con el negocio!`;

  const replies = buildQuickReplies({ opp, cleanName, domain, findingShort, sector });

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

module.exports = {
  buildColdOutreachTemplates
};
