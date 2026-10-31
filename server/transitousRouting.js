import { transitousUserAgent } from './transitousRailRealtime.js';

const DEFAULT_API = 'https://api.transitous.org';
export const TRANSITOUS_ROUTING_PREFIX = '/api/trip-record/routing/transit/';
const MINUTE = 60_000;
// One route search makes several plan requests (via sections, London and
// Eurostar checks), so the planner gets its own budget beside live trains.
const LIMITS = [[MINUTE, 90], [60 * MINUTE, 1500], [1440 * MINUTE, 8000]];
const CACHE_TTL = { plan: 5 * MINUTE, geocode: 1440 * MINUTE };
const MAX_CACHE_ENTRIES = 500;
// Transitous rejects bursts of more than about three parallel requests with
// 429 and no Retry-After; that is a burst limit, not an exhausted quota.
const MAX_PARALLEL_UPSTREAM = 2;
const BURST_BACKOFF_MS = 3000;

const MODE_PATTERN = /^[A-Z_]+(,[A-Z_]+)*$/;
// Coordinates or a feed-prefixed stop ID; IDs use many punctuation styles.
const PLACE_PATTERN = /^[^\u0000-\u001f]{1,200}$/;
const ENDPOINTS = {
  plan: {
    path: '/api/v5/plan',
    params: {
      fromPlace: PLACE_PATTERN, toPlace: PLACE_PATTERN,
      time: /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?Z$/,
      arriveBy: /^(true|false)$/, timetableView: /^(true|false)$/,
      numItineraries: /^([1-9]|1\d|20)$/, searchWindow: /^\d{1,5}$/,
      transitModes: MODE_PATTERN, minTransferTime: /^\d{1,3}$/, additionalTransferTime: /^\d{1,3}$/,
      transferTimeFactor: /^\d(\.\d{1,2})?$/,
      maxTransfers: /^\d{1,2}$/, pedestrianProfile: /^(FOOT|WHEELCHAIR)$/,
      requireBikeTransport: /^(true|false)$/, noCompulsoryReservation: /^(true|false)$/,
      detailedLegs: /^(true|false)$/, detailedTransfers: /^(true|false)$/, pageCursor: /^[\w|=+/-]{1,200}$/,
    },
    required: ['fromPlace', 'toPlace', 'time'],
  },
  geocode: {
    path: '/api/v1/geocode',
    params: { text: /^[^\u0000-\u001f]{2,100}$/, type: /^(STOP|ADDRESS|PLACE)$/, language: /^[a-z]{2}(-[A-Za-z]{2,4})?$/ },
    required: ['text'],
  },
};

// Only whitelisted parameters reach Transitous; anything else is rejected.
export function transitousRoutingRequest(requestUrl) {
  if (!requestUrl.pathname.startsWith(TRANSITOUS_ROUTING_PREFIX)) return null;
  const endpoint = ENDPOINTS[requestUrl.pathname.slice(TRANSITOUS_ROUTING_PREFIX.length)];
  if (!endpoint) return null;
  const params = new URLSearchParams();
  for (const [key, value] of requestUrl.searchParams) {
    const pattern = endpoint.params[key];
    if (!pattern || !pattern.test(value) || params.has(key)) return null;
    params.set(key, value);
  }
  if (endpoint.required.some(key => !params.has(key))) return null;
  params.sort();
  return { kind: endpoint === ENDPOINTS.plan ? 'plan' : 'geocode', path: endpoint.path, query: params.toString() };
}

export function createTransitousRouting({ apiUrl = DEFAULT_API, contact = '', fetchImpl = fetch, now = Date.now } = {}) {
  const api = String(apiUrl || DEFAULT_API).replace(/\/+$/, '');
  const userAgent = transitousUserAgent(contact);
  const cache = new Map();
  let requests = [];
  let blockedUntil = 0;
  let activeUpstream = 0;
  const waitingUpstream = [];

  async function withUpstreamSlot(task) {
    if (activeUpstream >= MAX_PARALLEL_UPSTREAM) await new Promise(resolve => waitingUpstream.push(resolve));
    else activeUpstream += 1;
    try {
      return await task();
    } finally {
      const next = waitingUpstream.shift();
      if (next) next();
      else activeUpstream -= 1;
    }
  }

  function limited(time) {
    requests = requests.filter(at => at > time - 1440 * MINUTE);
    let retryAt = blockedUntil > time ? blockedUntil : 0;
    for (const [window, limit] of LIMITS) {
      const inWindow = requests.filter(at => at > time - window);
      if (inWindow.length >= limit) retryAt = Math.max(retryAt, inWindow[inWindow.length - limit] + window);
    }
    return retryAt > time ? retryAt : 0;
  }

  return {
    async handle(requestUrl) {
      const request = transitousRoutingRequest(requestUrl);
      if (!request) return { status: 400, body: { error: 'Invalid Transitous routing request' } };
      const key = `${request.path}?${request.query}`;
      const time = now();
      const cached = cache.get(key);
      if (cached && cached.expiresAt > time) return { status: 200, text: cached.text };
      const retryAt = limited(time);
      if (retryAt) {
        return { status: 429, retryAfter: Math.ceil((retryAt - time) / 1000),
          body: { error: 'Transitous 查詢次數已達上限，請稍後再試。' } };
      }
      requests.push(time);
      let upstream;
      try {
        upstream = await withUpstreamSlot(() => fetchImpl(`${api}${key}`, {
          headers: { Accept: 'application/json', 'User-Agent': userAgent },
          signal: AbortSignal.timeout(45_000),
        }));
      } catch {
        return { status: 502, body: { error: '暫時無法連接 Transitous，請稍後再試。' } };
      }
      if (upstream.status === 429) {
        const retry = upstream.headers.get('retry-after');
        const answeredAt = now();
        const retryAt = /^\d+$/.test(retry || '') ? answeredAt + Number(retry) * 1000 : Date.parse(retry || '');
        blockedUntil = Math.max(blockedUntil, Number.isFinite(retryAt) ? retryAt : answeredAt + BURST_BACKOFF_MS);
        return { status: 429, retryAfter: Math.max(1, Math.ceil((blockedUntil - answeredAt) / 1000)),
          body: { error: 'Transitous 查詢次數已達上限，請稍後再試。' } };
      }
      const text = await upstream.text();
      if (upstream.ok) {
        cache.set(key, { text, expiresAt: time + CACHE_TTL[request.kind] });
        for (const [entryKey, entry] of cache) {
          if (cache.size <= MAX_CACHE_ENTRIES && entry.expiresAt > time) break;
          cache.delete(entryKey);
        }
      }
      // A MOTIS 404 means "place not found"; keep it distinct from a missing relay.
      const status = upstream.ok ? 200 : upstream.status === 404 ? 422 : upstream.status >= 500 ? 502 : upstream.status;
      return { status, text };
    },
  };
}
