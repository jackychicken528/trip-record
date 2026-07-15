const env = /** @type {Record<string, string | undefined>} */ (/** @type {any} */ (import.meta).env || {});

export const ROUTE_MODES = {
  road: {
    label: '汽車／巴士',
    profile: 'driving',
    provider: 'OSRM',
    serviceUrl: env.VITE_ROAD_ROUTING_URL || 'https://router.project-osrm.org/route/v1',
  },
  train: {
    label: '鐵路',
    profile: 'train',
    provider: 'signal.eu.org / OSRM',
    serviceUrl: env.VITE_RAIL_ROUTING_URL || 'https://signal.eu.org/osm/eu/route/v1',
  },
  custom: {
    label: '自訂繪製',
    provider: '使用者繪製',
  },
};

const NOMINATIM_URL = env.VITE_NOMINATIM_URL || 'https://nominatim.openstreetmap.org/search';
let lastGeocodeRequestAt = 0;

export function normalizeLatLng(point) {
  if (!point) return null;
  const lat = Number(Array.isArray(point) ? point[0] : point.lat);
  const lng = Number(Array.isArray(point) ? point[1] : point.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  return [lat, lng];
}

export function buildRoutingUrl(mode, startPoint, endPoint) {
  const config = ROUTE_MODES[mode];
  const start = normalizeLatLng(startPoint);
  const end = normalizeLatLng(endPoint);
  if (!config?.serviceUrl || !config.profile || !start || !end) return null;

  const baseUrl = config.serviceUrl.replace(/\/$/, '');
  const coordinates = `${start[1]},${start[0]};${end[1]},${end[0]}`;
  const params = new URLSearchParams({
    overview: 'full',
    geometries: 'geojson',
    alternatives: 'false',
    steps: 'false',
  });
  return `${baseUrl}/${config.profile}/${coordinates}?${params}`;
}

export async function fetchGeneratedRoute(mode, startPoint, endPoint, fetchImpl = fetch) {
  const url = buildRoutingUrl(mode, startPoint, endPoint);
  if (!url) throw new Error('請先設定有效的起點和終點。');

  const response = await fetchImpl(url, { headers: { Accept: 'application/json' } });
  if (!response.ok) throw new Error(`路線服務暫時無法使用（${response.status}）。`);

  const payload = await response.json();
  const route = payload.routes?.[0];
  const coordinates = route?.geometry?.coordinates;
  if (payload.code !== 'Ok' || !Array.isArray(coordinates) || coordinates.length < 2) {
    throw new Error(payload.message || '找不到連接這兩個地點的路線。');
  }

  return {
    coordinates,
    distanceKm: Number.isFinite(route.distance) ? route.distance / 1000 : calculateRouteDistanceKm(coordinates),
    durationSeconds: Number.isFinite(route.duration) ? route.duration : null,
    provider: ROUTE_MODES[mode].provider,
  };
}

export function calculateRouteDistanceKm(coordinates) {
  if (!Array.isArray(coordinates) || coordinates.length < 2) return 0;
  let distance = 0;
  for (let index = 1; index < coordinates.length; index += 1) {
    const [previousLng, previousLat] = coordinates[index - 1].map(Number);
    const [lng, lat] = coordinates[index].map(Number);
    if (![previousLng, previousLat, lng, lat].every(Number.isFinite)) continue;

    const toRadians = value => value * Math.PI / 180;
    const dLat = toRadians(lat - previousLat);
    const dLng = toRadians(lng - previousLng);
    const a = Math.sin(dLat / 2) ** 2
      + Math.cos(toRadians(previousLat)) * Math.cos(toRadians(lat)) * Math.sin(dLng / 2) ** 2;
    distance += 6371 * 2 * Math.asin(Math.min(1, Math.sqrt(a)));
  }
  return distance;
}

export function resolveTripDistanceKm(existingDistance, generatedDistance) {
  const hasExistingDistance = existingDistance !== undefined
    && existingDistance !== null
    && String(existingDistance).trim() !== '';
  if (hasExistingDistance) return existingDistance;
  return Number.isFinite(generatedDistance)
    ? Math.round(generatedDistance * 10) / 10
    : existingDistance;
}

export function createRouteGeoJSON({
  mode,
  coordinates,
  startName = '',
  endName = '',
  distanceKm,
  durationSeconds = null,
  generatedAt = new Date().toISOString(),
}) {
  const config = ROUTE_MODES[mode] || ROUTE_MODES.custom;
  const measuredDistance = Number.isFinite(distanceKm)
    ? distanceKm
    : calculateRouteDistanceKm(coordinates);

  return {
    type: 'FeatureCollection',
    features: [{
      type: 'Feature',
      geometry: {
        type: 'LineString',
        coordinates,
      },
      properties: {
        name: [startName, endName].filter(Boolean).join(' → ') || config.label,
        route_mode: mode,
        route_provider: config.provider,
        distance_km: Math.round(measuredDistance * 10) / 10,
        duration_seconds: Number.isFinite(durationSeconds) ? Math.round(durationSeconds) : null,
        generated_at: generatedAt,
      },
    }],
  };
}

export function createGeneratedRouteFileName(mode, date = new Date()) {
  const stamp = date.toISOString().replace(/[:.]/g, '-');
  return `generated-${mode || 'custom'}-route-${stamp}.geojson`;
}

function wait(milliseconds) {
  return new Promise(resolve => setTimeout(resolve, milliseconds));
}

export async function searchOsmPlaces(query, fetchImpl = fetch) {
  const trimmed = String(query || '').trim();
  if (!trimmed) return [];

  // The public Nominatim policy permits explicit searches but caps clients at 1 request/second.
  const elapsed = Date.now() - lastGeocodeRequestAt;
  if (elapsed < 1000) await wait(1000 - elapsed);
  lastGeocodeRequestAt = Date.now();

  const params = new URLSearchParams({
    q: trimmed,
    format: 'jsonv2',
    limit: '5',
    addressdetails: '0',
    'accept-language': 'zh-Hant,en',
  });
  const response = await fetchImpl(`${NOMINATIM_URL}?${params}`, {
    headers: { Accept: 'application/json' },
  });
  if (!response.ok) throw new Error(`地點搜尋暫時無法使用（${response.status}）。`);

  const payload = await response.json();
  return (Array.isArray(payload) ? payload : []).map(result => ({
    id: String(result.place_id),
    label: result.display_name,
    lat: Number(result.lat),
    lng: Number(result.lon),
    type: result.type || '',
  })).filter(result => normalizeLatLng(result));
}
