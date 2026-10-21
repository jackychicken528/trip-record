import { t } from './i18n.js';
const env = /** @type {Record<string, string | undefined>} */ (/** @type {any} */ (import.meta).env || {});
const DEFAULT_RAIL_ROUTING_URL = 'https://brouter.de/brouter';
const RAIL_ROUTING_PROXY_PREFIX = '/api/trip-record/routing/rail/brouter';

export const ROUTE_MODES = {
  road: {
    label: '汽車／巴士',
    profile: 'driving',
    provider: 'OSRM',
    serviceUrl: env.VITE_ROAD_ROUTING_URL || 'https://router.project-osrm.org/route/v1',
  },
  train: {
    label: '鐵路',
    profile: 'rail',
    provider: 'BRouter',
    serviceUrl: env.VITE_RAIL_ROUTING_URL || DEFAULT_RAIL_ROUTING_URL,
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

export function buildRoutingUrl(mode, startPoint, endPoint, viaPoints = []) {
  const config = ROUTE_MODES[mode];
  const points = [startPoint, ...(Array.isArray(viaPoints) ? viaPoints : []), endPoint]
    .map(normalizeLatLng);
  if (!config?.serviceUrl || !config.profile || points.some(point => !point)) return null;

  const baseUrl = config.serviceUrl.replace(/\/$/, '');
  if (mode === 'train') {
    const params = new URLSearchParams({
      lonlats: points.map(([lat, lng]) => `${lng},${lat}`).join('|'),
      profile: config.profile,
      alternativeidx: '0',
      format: 'geojson',
    });
    return `${baseUrl}?${params}`;
  }

  const coordinates = points.map(([lat, lng]) => `${lng},${lat}`).join(';');
  const params = new URLSearchParams({
    overview: 'full',
    geometries: 'geojson',
    alternatives: 'false',
    steps: 'false',
  });
  return `${baseUrl}/${config.profile}/${coordinates}?${params}`;
}

function buildRailRoutingProxyUrl(url) {
  if (!url.startsWith(`${DEFAULT_RAIL_ROUTING_URL}?`)) return null;
  return `${RAIL_ROUTING_PROXY_PREFIX}${url.slice(DEFAULT_RAIL_ROUTING_URL.length)}`;
}

async function requestGeneratedRoute(url, request) {
  const response = await request(url, { headers: { Accept: 'application/json' } });
  if (!response.ok) throw new Error(t("路線服務暫時無法使用（{0}）。", { 0: response.status }));
  return response.json();
}

function parseBRouterMetric(value) {
  if (typeof value !== 'number' && (typeof value !== 'string' || !value.trim())) return null;
  const metric = Number(value);
  return Number.isFinite(metric) && metric >= 0 ? metric : null;
}

export async function fetchGeneratedRoute(mode, startPoint, endPoint, viaPointsOrFetch = [], fetchImpl = fetch) {
  // Keep the previous four-argument form working for callers that inject fetch.
  const viaPoints = typeof viaPointsOrFetch === 'function' ? [] : viaPointsOrFetch;
  const request = typeof viaPointsOrFetch === 'function' ? viaPointsOrFetch : fetchImpl;
  const url = buildRoutingUrl(mode, startPoint, endPoint, viaPoints);
  if (!url) throw new Error(t("請先設定有效的起點和終點。"));

  const proxyUrl = mode === 'train' ? buildRailRoutingProxyUrl(url) : null;
  let payload;
  if (proxyUrl) {
    try {
      payload = await requestGeneratedRoute(proxyUrl, request);
    } catch {
      try {
        payload = await requestGeneratedRoute(url, request);
      } catch (error) {
        if (!(error instanceof TypeError)) throw error;
        throw new Error(t("無法連線至鐵路路線服務，請稍後再試。"));
      }
    }
  } else {
    payload = await requestGeneratedRoute(url, request);
  }

  if (mode === 'train') {
    const feature = payload.type === 'FeatureCollection' && Array.isArray(payload.features)
      ? payload.features.find(item => item?.geometry?.type === 'LineString')
      : null;
    const coordinates = feature?.geometry?.coordinates;
    if (!Array.isArray(coordinates) || coordinates.length < 2
      || coordinates.some(point => !Array.isArray(point) || !normalizeLatLng([point[1], point[0]]))) {
      throw new Error(payload.message || t("找不到連接這兩個地點的路線。"));
    }

    const distance = parseBRouterMetric(feature.properties?.['track-length']);
    return {
      // BRouter can include elevation; keep the existing [lng, lat] route contract.
      coordinates: coordinates.map(([lng, lat]) => [lng, lat]),
      distanceKm: distance !== null ? distance / 1000 : calculateRouteDistanceKm(coordinates),
      durationSeconds: parseBRouterMetric(feature.properties?.['total-time']),
      provider: ROUTE_MODES[mode].provider,
    };
  }

  const route = payload.routes?.[0];
  const coordinates = route?.geometry?.coordinates;
  if (payload.code !== 'Ok' || !Array.isArray(coordinates) || coordinates.length < 2) {
    throw new Error(payload.message || t("找不到連接這兩個地點的路線。"));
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

function closestRouteCoordinateIndex(coordinates, point) {
  const normalizedPoint = normalizeLatLng(point);
  if (!Array.isArray(coordinates) || coordinates.length === 0 || !normalizedPoint) return -1;
  const [pointLat, pointLng] = normalizedPoint;
  const longitudeScale = Math.cos(pointLat * Math.PI / 180);
  let closestIndex = -1;
  let closestDistance = Infinity;

  coordinates.forEach((coordinate, index) => {
    const normalizedCoordinate = normalizeLatLng([coordinate?.[1], coordinate?.[0]]);
    if (!normalizedCoordinate) return;
    const [lat, lng] = normalizedCoordinate;
    const distance = (lat - pointLat) ** 2 + ((lng - pointLng) * longitudeScale) ** 2;
    if (distance < closestDistance) {
      closestDistance = distance;
      closestIndex = index;
    }
  });
  return closestIndex;
}

export function findViaInsertionIndex(routeCoordinates, viaPoints, point) {
  const pointIndex = closestRouteCoordinateIndex(routeCoordinates, point);
  if (pointIndex < 0 || !Array.isArray(viaPoints)) return Array.isArray(viaPoints) ? viaPoints.length : 0;
  return viaPoints.reduce((insertionIndex, viaPoint) => (
    closestRouteCoordinateIndex(routeCoordinates, viaPoint) <= pointIndex
      ? insertionIndex + 1
      : insertionIndex
  ), 0);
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
  if (!response.ok) throw new Error(t("地點搜尋暫時無法使用（{0}）。", { 0: response.status }));

  const payload = await response.json();
  return (Array.isArray(payload) ? payload : []).map(result => ({
    id: String(result.place_id),
    label: result.display_name,
    lat: Number(result.lat),
    lng: Number(result.lon),
    type: result.type || '',
  })).filter(result => normalizeLatLng(result));
}
