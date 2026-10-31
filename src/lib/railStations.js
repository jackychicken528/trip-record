import { t } from './i18n.js';
import { API_BASE } from './railPlanner/constants.js';
import { stationCountry } from './railPlanner/journey-planner.js';

const normalizeName = value => String(value || '').normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
const withoutCountry = value => String(value || '').replace(/\s*\([^()]*\)\s*$/, '').trim();

export function exactRailStation(stations, name, country = '') {
  const candidates = [...new Map(stations.filter(station => station?.id && station.trainStation !== false)
    .map(station => [station.id, station])).values()];
  const fullMatches = candidates.filter(station => normalizeName(station.station) === normalizeName(name));
  if (fullMatches.length) return fullMatches.length === 1 ? fullMatches[0] : null;
  // A supplied country suffix must match too; never select another country's station.
  if (stationCountry(name)) return null;
  let countryName = country;
  if (/^[A-Z]{2}$/i.test(country)) {
    countryName = new Intl.DisplayNames(['en'], { type: 'region' }).of(country.toUpperCase());
  }
  const matches = candidates.filter(station => normalizeName(withoutCountry(station.station)) === normalizeName(name)
    && (!countryName || normalizeName(stationCountry(station.station)) === normalizeName(countryName)));
  return matches.length === 1 ? matches[0] : null;
}

/**
 * @param {object} trip
 * @param {string} side
 * @param {{ signal?: AbortSignal, fetchImpl?: typeof fetch }} [options]
 */
export async function resolveRailStation(trip, side, { signal, fetchImpl = fetch } = {}) {
  const name = trip[`${side}_station`] || '';
  const id = trip[`${side}_station_id`];
  if (id) {
    const lat = trip[`${side}_lat`];
    const lon = trip[`${side}_lng`];
    // Eurail station IDs are numeric; anything else came from Transitous.
    return { id, station: name, trainStation: true, ...(/^\d+$/.test(id) ? {} : { provider: 'transitous' }),
      ...(typeof lat === 'number' && typeof lon === 'number' ? { geocoordinates: { lat, lon } } : {}) };
  }
  if (!name.trim()) return null;
  const params = new URLSearchParams({ input: withoutCountry(name), results: '10' });
  const response = await fetchImpl(`${API_BASE}/locations?${params}`, { signal });
  if (!response.ok) throw new Error(t("車站搜尋失敗，請稍後重試。"));
  const stations = await response.json();
  if (!Array.isArray(stations)) throw new Error(t("無效的車站資料。"));
  return exactRailStation(stations, name, trip[`${side}_country`]);
}
