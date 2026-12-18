import { state } from '../state/store.js';

export function disconnectSse() {
  if (state.sseSource) {
    state.sseSource.close();
    state.sseSource = null;
  }
}

export function connectSse({
  onJobStatus,
  onLog,
  onLeadEvent,
  onScrapeCompleted,
  onLeadDeleted,
  onLeadsCleared
}) {
  disconnectSse();
  const es = new EventSource('/api/scrape/stream');
  state.sseSource = es;
  es.onmessage = (evt) => {
    try {
      const payload = JSON.parse(evt.data);
      if (payload.type === 'init' || payload.type === 'status') {
        onJobStatus?.(payload.job);
      } else if (payload.type === 'log') {
        onLog?.(payload.level, payload.message);
      } else if (payload.type === 'lead' && payload.lead) {
        onLeadEvent?.(payload);
      } else if (payload.type === 'scrape_completed') {
        onScrapeCompleted?.(payload);
      } else if (payload.type === 'lead_deleted' && payload.id) {
        onLeadDeleted?.(payload.id);
      } else if (payload.type === 'leads_cleared') {
        onLeadsCleared?.();
      }
    } catch (_) {}
  };
}
