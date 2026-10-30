import fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import {
  railRealtimeProvider, nextRailRefreshAt, railTripKey, railDepartureTimestamp, railEnquiryStartsAt, isRailEnquiryInWindow,
} from '../src/lib/ukRailRealtime.js';
import { TRANSITOUS_RAIL_MODES, transitousCandidates, readTransitousTrip, tripCoordinate } from '../src/lib/transitousRail.js';

const DEFAULT_API = 'https://api.transitous.org';
const MINUTE = 60_000;
// Transitous is a free community service: stay well below fair use.
const LIMITS = [[MINUTE, 20], [60 * MINUTE, 300], [1440 * MINUTE, 3000]];
const DEPARTURE_RADIUS_METRES = 600;
const MAX_CANDIDATES = 3;
const { version: APP_VERSION } = createRequire(import.meta.url)('../package.json');
const DEFAULT_CONTACT = 'https://github.com/jackychicken528/trip-record';

// The Transitous usage policy requires the application name, version and a
// contact address in every request: https://transitous.org/api/
export function transitousUserAgent(contact) {
  const value = String(contact || '').trim().replace(/^mailto:/i, '').replace(/[^\x20-\x7e]/g, '').slice(0, 200);
  return `trip-record/${APP_VERSION} (${value || DEFAULT_CONTACT})`;
}

class TransitousError extends Error {
  constructor(message, retryAt = 0) { super(message); this.retryAt = retryAt; }
}

export function createTransitousRailRealtime({ dataDir, apiUrl = DEFAULT_API, contact = '', fetchImpl = fetch, now = Date.now }) {
  const api = String(apiUrl || DEFAULT_API).replace(/\/+$/, '');
  const userAgent = transitousUserAgent(contact);
  const cacheFile = path.join(dataDir, 'transitous-cache.json');
  let state = { entries: {}, requests: [] };
  let queue = Promise.resolve();
  const ready = fs.readFile(cacheFile, 'utf8').then(text => {
    const saved = JSON.parse(text);
    state = { ...state, ...saved, entries: saved.entries || {}, requests: saved.requests || [] };
  }).catch(() => {});

  async function save() {
    await fs.mkdir(dataDir, { recursive: true });
    const temp = `${cacheFile}.tmp`;
    await fs.writeFile(temp, JSON.stringify(state), { mode: 0o600 });
    await fs.rename(temp, cacheFile);
  }

  async function request(endpoint, params) {
    const time = now();
    state.requests = state.requests.filter(at => at > time - 1440 * MINUTE);
    let retryAt = 0;
    for (const [window, limit] of LIMITS) {
      const inWindow = state.requests.filter(at => at > time - window).sort((a, b) => a - b);
      if (inWindow.length >= limit) retryAt = Math.max(retryAt, inWindow[inWindow.length - limit] + window + 1000);
    }
    if (retryAt > time) throw new TransitousError('Transitous 查詢次數已達上限，稍後自動重試。', retryAt);
    if (state.blockedUntil > time) throw new TransitousError(state.blockedMessage || 'Transitous 暫時無法使用，稍後自動重試。', state.blockedUntil);
    state.requests.push(time);
    let response;
    try {
      response = await fetchImpl(`${api}${endpoint}?${new URLSearchParams(params)}`, {
        headers: { Accept: 'application/json', 'User-Agent': userAgent },
        signal: AbortSignal.timeout(15_000),
      });
    } catch {
      throw new TransitousError('暫時無法連接 Transitous，稍後自動重試。');
    }
    if (response.status === 429) {
      const retry = response.headers.get('retry-after');
      state.blockedUntil = Math.max(time + MINUTE, /^\d+$/.test(retry || '') ? time + Number(retry) * 1000 : Date.parse(retry) || time + 10 * MINUTE);
      state.blockedMessage = 'Transitous 查詢次數已達上限，稍後自動重試。';
      throw new TransitousError(state.blockedMessage, state.blockedUntil);
    }
    if (response.status === 400 || response.status === 404) return null;
    if (!response.ok) throw new TransitousError('Transitous 暫時無法提供資料，稍後自動重試。');
    try { return await response.json(); } catch { throw new TransitousError('Transitous 回傳的資料無法讀取。'); }
  }

  async function departures(stop, plannedAt) {
    const params = {
      // The window applies to live times, so it must also cover delayed trains.
      time: new Date(plannedAt - MINUTE).toISOString(), window: '7200', n: '1',
      mode: TRANSITOUS_RAIL_MODES.join(','),
      // A radius also covers the same station's stops from other data sources.
      ...(stop.stopId ? { stopId: stop.stopId } : { center: stop.center }), radius: String(DEPARTURE_RADIUS_METRES),
    };
    return (await request('/api/v5/stoptimes', params))?.stopTimes || [];
  }

  async function geocodeStop(name) {
    const matches = await request('/api/v1/geocode', { text: String(name || '').slice(0, 100), type: 'STOP' });
    const stop = (Array.isArray(matches) ? matches : [])
      .find(match => (match.modes || []).some(mode => TRANSITOUS_RAIL_MODES.includes(mode)));
    return stop?.id ? { stopId: stop.id } : null;
  }

  async function query(trip, previous, plannedAt) {
    if (previous?.serviceId) {
      const matched = readTransitousTrip(await request('/api/v5/trip', { tripId: previous.serviceId }), trip, plannedAt);
      if (matched) return matched;
    }
    // Prefer the station coordinates; names differ between languages and feeds.
    const coordinate = tripCoordinate(trip, 'departure');
    let candidates = coordinate
      ? transitousCandidates(await departures({ center: coordinate.join(',') }, plannedAt), trip, plannedAt) : [];
    if (!candidates.length) {
      const stop = await geocodeStop(trip.departure_station);
      if (!stop && !coordinate) return { status: 'station_not_found', message: 'Transitous 找不到出發站，請使用車站全名或在地圖上設定車站位置。' };
      if (stop) candidates = transitousCandidates(await departures(stop, plannedAt), trip, plannedAt);
    }
    if (!candidates.length) return { status: 'not_found', message: 'Transitous 時間表找不到此班列車，請檢查日期、原定出發時間、車站及列車編號。' };
    const matches = [];
    for (const candidate of candidates.slice(0, MAX_CANDIDATES)) {
      const matched = readTransitousTrip(await request('/api/v5/trip', { tripId: candidate.tripId }), trip, plannedAt);
      if (matched) matches.push(matched);
    }
    if (matches.length > 1) return { status: 'ambiguous', message: 'Transitous 有多班相同時間及方向的列車，請在項目名稱填入列車編號（例如 ICE 123）。' };
    return matches[0] || { status: 'not_found', message: 'Transitous 班次未按所選方向停靠目的站，請檢查行程。' };
  }

  async function lookupOne(trip, profile) {
    if (railRealtimeProvider(trip) !== 'transitous') return null;
    const key = railTripKey(trip);
    const plannedAt = railDepartureTimestamp(trip);
    if (!Number.isFinite(plannedAt)) return { status: 'invalid', message: '請填入有效的日期及當地出發時間。', nextRefreshAt: null };
    const startsAt = railEnquiryStartsAt(trip);
    if (now() < startsAt) return { status: 'scheduled', nextRefreshAt: startsAt };
    const saved = state.entries[key];
    const previous = saved && Date.parse(saved.checkedAt) >= startsAt ? saved : null;
    if (previous?.arrival?.actual) return previous;
    if (!isRailEnquiryInWindow(trip, previous, now())) return { status: 'completed', nextRefreshAt: null };
    if (previous) {
      // Entries are shared between accounts; apply this caller's schedule.
      const nextRefreshAt = nextRailRefreshAt(trip, previous, now(), profile);
      if (nextRefreshAt == null || nextRefreshAt > now()) return { ...previous, nextRefreshAt };
    }
    let result;
    try { result = await query(trip, previous, plannedAt); }
    catch (error) {
      const matched = previous?.status === 'matched';
      result = { ...(matched ? previous : {}), provider: 'transitous', status: matched ? 'matched' : 'error', stale: true,
        message: error instanceof TransitousError ? error.message : '即時列車資料暫時無法更新。',
        retryAt: Math.max(error.retryAt || 0, now() + MINUTE) };
      // A batch of new trips must not repeatedly call an unavailable service.
      state.blockedUntil = Math.max(state.blockedUntil || 0, result.retryAt);
      state.blockedMessage = result.message;
    }
    result.provider = 'transitous';
    result.checkedAt = new Date(now()).toISOString();
    if (!result.stale) result.updatedAt = result.checkedAt;
    result.nextRefreshAt = nextRailRefreshAt(trip, result, now(), profile);
    state.entries[key] = result;
    // Old cache entries contain only public timetable information.
    for (const [entryKey, entry] of Object.entries(state.entries)) {
      if (Date.parse(entry.checkedAt) < now() - 15 * 1440 * MINUTE) delete state.entries[entryKey];
    }
    await save();
    return result;
  }

  return {
    lookup(trips, profile = null) {
      // Serialize lookups and cache mutations across tabs/users.
      const operation = queue.then(async () => {
        await ready;
        const results = {};
        for (const trip of trips) results[trip.id] = await lookupOne(trip, profile);
        return results;
      });
      queue = operation.catch(() => {});
      return operation;
    },
  };
}
