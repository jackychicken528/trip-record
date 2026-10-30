import fs from 'node:fs/promises';
import path from 'node:path';
import {
  isUkRailTrip, nextRailRefreshAt, railTripKey, ukRailTimestamp, railEnquiryStartsAt, isRailEnquiryInWindow,
  resolveRailStation, railServiceCandidates, readRailService,
} from '../src/lib/ukRailRealtime.js';

const API = 'https://data.rtt.io';
const MATCHING_VERSION = 2;
const MINUTE = 60_000;
const LIMITS = [[MINUTE, 10], [60 * MINUTE, 100], [1440 * MINUTE, 1000], [10080 * MINUTE, 10000]];

class RttError extends Error {
  constructor(message, retryAt = 0) { super(message); this.retryAt = retryAt; }
}

export function createUkRailRealtime({ refreshToken, dataDir, fetchImpl = fetch, now = Date.now }) {
  const cacheFile = path.join(dataDir, 'rtt-cache.json');
  let state = { entries: {}, requests: [], locations: [], locationsCheckedAt: 0, matchingVersion: MATCHING_VERSION };
  let accessToken = null;
  let validUntil = 0;
  let queue = Promise.resolve();
  const ready = fs.readFile(cacheFile, 'utf8').then(text => {
    const saved = JSON.parse(text);
    state = { ...state, ...saved,
      entries: saved.matchingVersion === MATCHING_VERSION ? saved.entries || {} : {},
      matchingVersion: MATCHING_VERSION,
    };
  }).catch(() => {});

  async function save() {
    await fs.mkdir(dataDir, { recursive: true });
    const temp = `${cacheFile}.tmp`;
    await fs.writeFile(temp, JSON.stringify(state), { mode: 0o600 });
    await fs.rename(temp, cacheFile);
  }

  async function request(endpoint, token) {
    const time = now();
    state.requests = state.requests.filter(at => at > time - 10080 * MINUTE);
    let retryAt = 0;
    for (const [window, limit] of LIMITS) {
      const inWindow = state.requests.filter(at => at > time - window).sort((a, b) => a - b);
      if (inWindow.length >= limit) retryAt = Math.max(retryAt, inWindow[inWindow.length - limit] + window + 1000);
    }
    if (retryAt > time) throw new RttError('RTT 查詢額度已達上限，稍後自動重試。', retryAt);
    if (state.blockedUntil > time) throw new RttError(state.blockedMessage || 'RTT 查詢額度已達上限，稍後自動重試。', state.blockedUntil);
    state.requests.push(time);
    await save(); // Retain quota usage across server restarts, including failed calls.
    let response;
    try {
      response = await fetchImpl(`${API}${endpoint}`, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', Version: '2026-04-09' },
        signal: AbortSignal.timeout(15_000),
      });
    } catch {
      throw new RttError('暫時無法連接 RTT，稍後自動重試。');
    }
    if (response.status === 429) {
      const retry = response.headers.get('retry-after');
      state.blockedUntil = Math.max(time + MINUTE, /^\d+$/.test(retry || '') ? time + Number(retry) * 1000 : Date.parse(retry) || time + 10 * MINUTE);
      state.blockedMessage = 'RTT 查詢額度已達上限，稍後自動重試。';
      await save();
      throw new RttError('RTT 查詢額度已達上限，稍後自動重試。', state.blockedUntil);
    }
    if (response.status === 401 || response.status === 403) {
      accessToken = null;
      validUntil = 0;
      throw new RttError('RTT 授權失敗，請檢查伺服器的 RTT token 設定。', time + 10 * MINUTE);
    }
    if (response.status === 204 || response.status === 404) return null;
    if (!response.ok) throw new RttError('RTT 暫時無法提供資料，稍後自動重試。');
    try { return await response.json(); } catch { throw new RttError('RTT 回傳的資料無法讀取。'); }
  }

  async function getToken() {
    if (accessToken && validUntil > now() + MINUTE) return accessToken;
    const result = await request('/api/get_access_token', refreshToken);
    if (!result?.token) throw new RttError('RTT 未能提供存取憑證，請檢查伺服器設定。');
    accessToken = result.token;
    validUntil = Date.parse(result.validUntil) || now() + 5 * MINUTE;
    return accessToken;
  }

  async function query(trip, previous) {
    const token = await getToken();
    if (!state.locations.length || state.locationsCheckedAt < now() - 7 * 1440 * MINUTE) {
      const data = await request('/data/locations_ungrouped', token);
      if (!Array.isArray(data?.locations)) throw new RttError('RTT 車站資料暫時無法使用。');
      state.locations = data.locations.filter(item => item.namespace === 'gb-nr');
      state.locationsCheckedAt = now();
    }
    const departureCode = resolveRailStation(trip.departure_station, state.locations);
    const arrivalCode = resolveRailStation(trip.arrival_station, state.locations);
    if (!departureCode || !arrivalCode) return { status: 'station_not_found', message: '無法確認 RTT 車站，請使用英文全名或 CRS 車站代碼（例如 EUS）。' };
    if (departureCode === arrivalCode) return { status: 'not_found', message: '起點與終點相同，無法確認 RTT 班次。' };
    if (previous?.serviceId) {
      const data = await request(`/gb-nr/service?${new URLSearchParams({ uniqueIdentity: previous.serviceId.replace(/^gb-nr:/, '') })}`, token);
      const matched = readRailService(data, trip, departureCode, arrivalCode);
      if (matched) return matched;
    }
    // No timezone suffix: the API interprets this as the station's local time.
    const params = new URLSearchParams({ code: departureCode, filterTo: arrivalCode, timeFrom: `${trip.date}T${trip.departure_time}:00` });
    const board = await request(`/gb-nr/location?${params}`, token);
    const candidates = railServiceCandidates(board?.services, trip);
    if (candidates.length > 1) return { status: 'ambiguous', message: 'RTT 有多班相同時間及方向的列車，暫時無法唯一確認班次。' };
    if (!candidates.length) return { status: 'not_found', message: 'RTT 時間表找不到此班列車，請檢查日期、原定出發時間及方向；遠期班次可能尚未公布。' };
    const serviceId = candidates[0].scheduleMetadata.uniqueIdentity;
    if (!serviceId) throw new RttError('RTT 班次缺少識別資料。');
    const data = await request(`/gb-nr/service?${new URLSearchParams({ uniqueIdentity: serviceId.replace(/^gb-nr:/, '') })}`, token);
    return readRailService(data, trip, departureCode, arrivalCode)
      || { status: 'not_found', message: 'RTT 班次未按所選方向停靠目的站，請檢查行程。' };
  }

  async function lookupOne(trip, profile) {
    if (!isUkRailTrip(trip)) return null;
    const key = railTripKey(trip);
    const departure = ukRailTimestamp(trip.date, trip.departure_time);
    if (!Number.isFinite(departure)) return { status: 'invalid', message: '請填入有效的日期及英國當地出發時間。', nextRefreshAt: null };
    const startsAt = railEnquiryStartsAt(trip);
    if (now() < startsAt) return { status: 'scheduled', nextRefreshAt: startsAt };
    // Discard checks made before the four-hour window by older app versions.
    const saved = state.entries[key];
    const previous = saved && Date.parse(saved.checkedAt) >= startsAt ? saved : null;
    if (previous?.arrival?.actual) return previous;
    if (departure >= now() - 14 * 1440 * MINUTE && !isRailEnquiryInWindow(trip, previous, now())) {
      return { status: 'completed', nextRefreshAt: null };
    }
    if (previous) {
      // Entries are shared between accounts; apply this caller's schedule.
      const nextRefreshAt = nextRailRefreshAt(trip, previous, now(), profile);
      if (nextRefreshAt == null || nextRefreshAt > now()) return { ...previous, nextRefreshAt };
    }
    let result;
    if (departure < now() - 14 * 1440 * MINUTE) {
      result = { status: 'outside_history', message: 'RTT 僅提供最近 14 天的歷史資料。' };
    } else if (!refreshToken) {
      return { status: 'unavailable', message: '即時列車資訊尚未啟用，請在伺服器設定 RTT token。', nextRefreshAt: now() + 10 * MINUTE };
    } else {
      try { result = await query(trip, previous); }
      catch (error) {
        result = { ...(previous?.status === 'matched' ? previous : {}), status: previous?.status === 'matched' ? 'matched' : 'error', stale: true, message: error instanceof RttError ? error.message : '即時列車資料暫時無法更新。', retryAt: Math.max(error.retryAt || 0, now() + MINUTE) };
        // A batch of new trips must not repeatedly call an unavailable service.
        state.blockedUntil = Math.max(state.blockedUntil || 0, result.retryAt);
        state.blockedMessage = result.message;
      }
    }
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
      // Serialize lookup, token refresh and cache mutations across tabs/users.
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
