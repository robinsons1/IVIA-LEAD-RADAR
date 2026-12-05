/**
 * Detecta si una nueva auditoría cambió la condición digital o el puntaje de un prospecto existente
 */
function computeAuditChange(existing, incoming, source = 'scrape') {
  if (!existing || !incoming) return null;

  const prevScore = Number(existing.score) || 0;
  const newScore = Number(incoming.score) || 0;
  const scoreDelta = newScore - prevScore;

  const prevOpportunity = existing.primaryOpportunity || '';
  const newOpportunity = incoming.primaryOpportunity || '';
  const prevLabel = existing.primaryLabel || prevOpportunity || 'Sin diagnóstico';
  const newLabel = incoming.primaryLabel || newOpportunity || 'Sin diagnóstico';

  const prevAudit = existing.audit || {};
  const newAudit = incoming.audit || {};

  const reasons = [];
  let worsenedSignals = 0;
  let improvedSignals = 0;

  const isWebType = (t) => t === 'CUSTOM_DOMAIN' || t === 'FREE_BUILDER';
  if (isWebType(prevAudit.urlType) && isWebType(newAudit.urlType)) {
    if (prevAudit.reachable && !newAudit.reachable) {
      reasons.push('Web pasó a Caída');
      worsenedSignals++;
    } else if (!prevAudit.reachable && newAudit.reachable) {
      reasons.push('Web volvió a cargar');
      improvedSignals++;
    }

    if (prevAudit.hasValidSsl && !newAudit.hasValidSsl && newAudit.reachable) {
      reasons.push('Perdió certificado SSL');
      worsenedSignals++;
    } else if (!prevAudit.hasValidSsl && newAudit.hasValidSsl && newAudit.reachable) {
      reasons.push('Activó certificado SSL');
      improvedSignals++;
    }
  }

  if (prevAudit.urlType && prevAudit.urlType !== 'NO_WEBSITE' && newAudit.urlType === 'NO_WEBSITE') {
    reasons.push('Se quedó sin sitio web');
    worsenedSignals++;
  } else if (prevAudit.urlType === 'NO_WEBSITE' && newAudit.urlType && newAudit.urlType !== 'NO_WEBSITE') {
    reasons.push('Agregó sitio web');
    improvedSignals++;
  }

  if (!existing.isWhatsappMobile && incoming.isWhatsappMobile) {
    reasons.push('Ahora tiene WhatsApp móvil');
  }

  if (prevOpportunity && newOpportunity && prevOpportunity !== newOpportunity && reasons.length === 0) {
    reasons.push(`Diagnóstico: ${prevLabel} → ${newLabel}`);
  }

  if (scoreDelta === 0 && reasons.length === 0 && prevOpportunity === newOpportunity) {
    return null;
  }

  let kind = 'changed';
  if (worsenedSignals > 0 || scoreDelta > 0) {
    kind = 'worsened';
  } else if (improvedSignals > 0 || scoreDelta < 0) {
    kind = 'improved';
  }

  const scorePart =
    scoreDelta !== 0
      ? `Score ${prevScore} → ${newScore} (${scoreDelta > 0 ? '+' : ''}${scoreDelta})`
      : `Score ${newScore}`;
  const reasonPart = reasons.slice(0, 2).join(' · ');
  const summary = reasonPart ? `${scorePart} · ${reasonPart}` : scorePart;

  return {
    date: new Date().toISOString(),
    source,
    prevScore,
    newScore,
    scoreDelta,
    prevOpportunity,
    newOpportunity,
    prevLabel,
    newLabel,
    kind,
    reasons,
    summary
  };
}

module.exports = {
  computeAuditChange
};
