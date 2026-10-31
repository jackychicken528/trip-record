import { trainBadgeClass } from './railPlanner/journey-planner.js';
import { railLegKey } from './railMetadata.js';
import { createGeneratedRouteFileName, createRouteGeoJSON, fetchGeneratedRoute, normalizeLatLng } from './routeBuilder.js';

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

function timedFetch(url, init = {}) {
  return fetch(url, { ...init, signal: AbortSignal.timeout(ROUTE_TIMEOUT_MS) });
}

// Routes and uploads one route file per leg before the journey is saved, so
// new trips are created with their route instead of being edited afterwards.
// A leg whose route fails keeps the straight line.
export async function generateRailRouteFiles(journey, legKeys, { uploadFile, fetchRoute = (...args) => fetchGeneratedRoute(...args, timedFetch) }) {
  const wanted = new Set(legKeys);
  const files = {};
  for (const leg of journey?.legs || []) {
    if (leg.type !== 'TRAIN_TRAVEL') continue;
    const legKey = railLegKey(leg);
    const request = wanted.has(legKey) && !files[legKey] && legRouteRequest(leg);
    if (!request) continue;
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
