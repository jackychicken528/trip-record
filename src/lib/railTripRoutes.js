import { trainBadgeClass } from './railPlanner/journey-planner.js';
import { railLegKey } from './railMetadata.js';
import { cleanStationName } from './railJourney.js';
import { calculateRouteDistanceKm, createGeneratedRouteFileName, createRouteGeoJSON, fetchGeneratedRoute, normalizeLatLng } from './routeBuilder.js';

const ROUTE_TIMEOUT_MS = 20000;

// Buses follow the road network and every train or city-rail service the
// railway network. Ferries and other modes keep their straight line.
export function legRouteMode(leg) {
  const badge = trainBadgeClass(leg);
  if (badge === 'bus') return 'road';
  if (badge === 'ferry' || badge === 'other-transit') return null;
  return 'train';
}

function stopPoint(place) {
  const { lat, lon } = place?.geocoordinates || {};
  return normalizeLatLng(lat === undefined || lon === undefined ? null : [lat, lon]);
}

// Each leg is routed from its departure to its arrival station only.
export function legRouteRequest(leg) {
  const mode = legRouteMode(leg);
  const start = stopPoint(leg?.start);
  const end = stopPoint(leg?.end);
  return mode && start && end ? { mode, start, end } : null;
}

const ROUTE_MODE_BY_MAIN_CATEGORY = { 'main-bus': 'road', 'main-rail': 'train', 'main-high-speed-rail': 'train', 'main-city-rail': 'train' };
// A previous trip's station counts as the same stop by ID or name, unless its
// coordinates put it far away from the leg's stop.
const SAME_STOP_MAX_KM = 2;

function stationNames(value) {
  const text = String(value ?? '');
  return [text, text.replace(/\s*\([^)]*\)\s*$/, '')]
    .map(name => cleanStationName(name).toLowerCase()).filter(Boolean);
}

function sameStop(trip, side, place) {
  const point = stopPoint(place);
  const [lat, lng] = [trip[`${side}_lat`], trip[`${side}_lng`]];
  const tripPoint = [lat, lng].some(value => value === '' || value == null) ? null : normalizeLatLng([lat, lng]);
  if (point && tripPoint && calculateRouteDistanceKm([[point[1], point[0]], [tripPoint[1], tripPoint[0]]]) > SAME_STOP_MAX_KM) return false;
  if (place?.id && trip[`${side}_station_id`] && String(trip[`${side}_station_id`]) === String(place.id)) return true;
  const names = stationNames(trip[`${side}_station`]);
  return stationNames(place?.station).some(name => names.includes(name));
}

// The newest owned, active trip of the same route mode between the same two
// stops, preferring the same direction over a reversed one.
export function findPreviousRoute(leg, request, trips = []) {
  const candidates = trips.filter(trip => trip?.kml_url && !trip.trashed_at && !trip._shared
    && ROUTE_MODE_BY_MAIN_CATEGORY[trip.main_category_id] === request.mode)
    .sort((a, b) => String(b.updated_date || b.created_date || '').localeCompare(String(a.updated_date || a.created_date || '')));
  return candidates.find(trip => sameStop(trip, 'departure', leg.start) && sameStop(trip, 'arrival', leg.end))
    || candidates.find(trip => sameStop(trip, 'departure', leg.end) && sameStop(trip, 'arrival', leg.start))
    || null;
}

function previousRouteFile(trip) {
  const distance = Number(trip.distance_km);
  return { kml_url: trip.kml_url, kml_file_name: trip.kml_file_name || '', kml_stored_file_name: trip.kml_stored_file_name || '',
    ...(Number.isFinite(distance) && distance > 0 ? { distance_km: distance } : {}) };
}

function timedFetch(url, init = {}) {
  return fetch(url, { ...init, signal: AbortSignal.timeout(ROUTE_TIMEOUT_MS) });
}

// Gives each leg a route file before the journey is saved, so new trips are
// created with their route instead of being edited afterwards. A previous
// trip's route between the same stops is reused; otherwise one is generated
// and uploaded. A leg whose route fails keeps the straight line.
export async function generateRailRouteFiles(journey, legKeys, { uploadFile, previousTrips = [], fetchRoute = (...args) => fetchGeneratedRoute(...args, timedFetch) }) {
  const wanted = new Set(legKeys);
  const files = {};
  for (const leg of journey?.legs || []) {
    if (leg.type !== 'TRAIN_TRAVEL') continue;
    const legKey = railLegKey(leg);
    const request = wanted.has(legKey) && !files[legKey] && legRouteRequest(leg);
    if (!request) continue;
    const previous = findPreviousRoute(leg, request, previousTrips);
    if (previous) {
      files[legKey] = previousRouteFile(previous);
      continue;
    }
    try {
      const route = await fetchRoute(request.mode, request.start, request.end);
      const geojson = createRouteGeoJSON({ mode: request.mode, coordinates: route.coordinates, startName: leg.start.station,
        endName: leg.end.station, distanceKm: route.distanceKm, durationSeconds: route.durationSeconds });
      const fileName = createGeneratedRouteFileName(request.mode);
      const upload = await uploadFile(new File([JSON.stringify(geojson)], fileName, { type: 'application/geo+json' }));
      if (!upload?.file_url) continue;
      files[legKey] = { kml_url: upload.file_url, kml_file_name: upload.file_name || fileName,
        kml_stored_file_name: upload.stored_file_name || '', distance_km: geojson.features[0].properties.distance_km };
    } catch (error) {
      console.warn('Route generation failed for', leg.start?.station, '→', leg.end?.station, error);
    }
  }
  return files;
}
