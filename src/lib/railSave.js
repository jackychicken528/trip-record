import { t } from './i18n.js';
import { convertRailJourney, linkedJourneyIsCurrent, RAIL_TRIP_FIELDS, tripScheduleKey, withExistingStationNames } from './railJourney.js';
import { findDuplicateTrips } from './importDuplicate.js';

function fail(message, statusCode = 400) { throw Object.assign(new Error(message), { statusCode, status: statusCode }); }
function version(record) { return record?.updated_date || record?.created_date || null; }

const ROUTE_FILE_FIELDS = ['kml_url', 'kml_file_name', 'kml_stored_file_name'];

// The route fields a new trip takes from a generated route file. A distance
// already known from the timetable is kept.
function routeFileFields(file, trip) {
  if (!file || typeof file !== 'object' || typeof file.kml_url !== 'string' || !file.kml_url || file.kml_url.length > 2048) return {};
  const fields = Object.fromEntries(ROUTE_FILE_FIELDS.filter(field => typeof file[field] === 'string')
    .map(field => [field, file[field].slice(0, 2048)]));
  const hasDistance = trip.distance_km !== undefined && trip.distance_km !== null && String(trip.distance_km).trim() !== '';
  if (!hasDistance && Number.isFinite(file.distance_km) && file.distance_km > 0) fields.distance_km = file.distance_km;
  return fields;
}

// Pure, shared transaction preparation. Backends commit all returned stores in
// one transaction; validation never mutates the caller's previous snapshot.
export function prepareRailSave(stores, request, user, { now = new Date().toISOString(), uuid = () => crypto.randomUUID() } = {}) {
  if (!request || typeof request.operationId !== 'string' || !/^[\w-]{1,100}$/.test(request.operationId)) fail(t("缺少有效的儲存操作編號。"));
  const receipt = (stores.RailSaveOperation || []).find(item => item.user_id === user.id && item.operation_id === request.operationId);
  const signature = JSON.stringify(request);
  if (receipt) {
    if (receipt.signature !== signature) fail(t("此操作編號已用於其他內容。"), 409);
    return { replay: true, result: receipt.result };
  }
  const { payload, journeyId, replaceTripId, expectedTrips = [], timezoneOverrides = {} } = request;
  if (!payload?.journey || !Array.isArray(payload.journey.legs) || payload.journey.legs.length > 160) fail(t("無效的列車行程。"));
  if (!payload.origin?.id || !payload.destination?.id || !Array.isArray(payload.vias) || payload.vias.length > 12 || payload.vias.some(via => !via?.id)) fail(t("行程缺少有效的車站。"));
  if (typeof request.tripName !== 'string' || request.tripName.length > 80) fail(t("行程名稱最多為 80 字。"));
  if (!Array.isArray(expectedTrips)) fail(t("無效的行程版本。"));
  const { routeFiles = {} } = request;
  if (!routeFiles || typeof routeFiles !== 'object' || Array.isArray(routeFiles) || Object.keys(routeFiles).length > 160) fail(t("無效的路線檔案。"));
  const allTrips = stores.Trip || [];
  const owned = allTrips.filter(item => item.user_id === user.id);
  const previous = journeyId ? (stores.RailJourney || []).find(item => item.id === journeyId && item.user_id === user.id) : null;
  if (journeyId && (!previous || version(previous) !== request.expectedJourneyVersion)) fail(t("行程已在其他視窗變更，請重新載入後再預覽。"), 409);
  if (previous && !linkedJourneyIsCurrent(previous, owned)) fail(t("部分列車已修改或移除，請重新載入並以單一列車調整。"), 409);
  const previousIds = previous ? previous.entries.map(entry => entry.trip_id) : replaceTripId ? [replaceTripId] : [];
  if (expectedTrips.length !== previousIds.length || new Set(expectedTrips.map(item => item.id)).size !== previousIds.length
    || previousIds.some(id => !expectedTrips.some(item => item.id === id))) fail(t("行程版本不完整，請重新載入。"), 409);
  const originals = previousIds.map(id => {
    const trip = owned.find(item => item.id === id && !item.trashed_at);
    if (!trip || version(trip) !== expectedTrips.find(item => item.id === id)?.version) fail(t("列車已在其他視窗變更，請重新載入後再預覽。"), 409);
    return trip;
  });
  const settings = (stores.TripSettings || []).filter(item => item.user_id === user.id).sort((a, b) => String(b.created_date).localeCompare(String(a.created_date)))[0];
  let converted;
  try { converted = withExistingStationNames(convertRailJourney(payload.journey, settings, timezoneOverrides), owned, previous, settings); }
  catch (error) { fail(error.message); }
  if (!converted.length || converted.some(entry => entry.issues.length)) fail(t("請確認每一班列車的時區後再儲存。"));
  if (!previous && !replaceTripId && !request.allowDuplicates
    && findDuplicateTrips(converted.map(entry => entry.trip), owned.filter(item => !item.trashed_at)).duplicates.length) fail(t("已有相同列車，請在預覽中確認允許重複加入。"), 409);
  const id = previous?.id || uuid();
  const used = new Set();
  const entries = [];
  const savedTrips = converted.map(entry => {
    const match = previous?.entries.find(item => !used.has(item.trip_id) && item.leg_key === entry.legKey
      && item.schedule_key === tripScheduleKey(entry.trip));
    let trip;
    if (match) {
      used.add(match.trip_id);
      trip = { ...originals.find(item => item.id === match.trip_id), trip_name: request.tripName.trim(), updated_date: now };
    } else {
      trip = { ...Object.fromEntries(RAIL_TRIP_FIELDS.filter(field => entry.trip[field] !== undefined).map(field => [field, entry.trip[field]])),
        id: uuid(), trip_name: request.tripName.trim(), user_id: user.id, created_by: user.email,
        created_date: now, updated_date: now };
      Object.assign(trip, routeFileFields(routeFiles[entry.legKey], trip));
    }
    Object.assign(trip, { rail_journey_id: id, rail_leg_key: entry.legKey });
    entries.push({ trip_id: trip.id, leg_index: entry.legIndex, leg_key: entry.legKey, schedule_key: tripScheduleKey(trip) });
    return trip;
  });
  const trashedTripIds = originals.filter(item => !used.has(item.id)).map(item => item.id);
  const changed = new Map(savedTrips.map(item => [item.id, item]));
  originals.filter(item => trashedTripIds.includes(item.id)).forEach(item => changed.set(item.id, { ...item, trashed_at: now, updated_date: now }));
  const record = { ...payload, id, title: request.tripName.trim(), entries, revision: (previous?.revision || 0) + 1,
    user_id: user.id, created_by: previous?.created_by || user.email, created_date: previous?.created_date || now, updated_date: now };
  const result = { journey: record, trips: savedTrips, trashedTripIds };
  const operation = { id: uuid(), user_id: user.id, operation_id: request.operationId, signature, result, created_date: now };
  return { result, changes: { trips: [...changed.values()], journey: record, operation } };
}

export function applyRailSave(stores, prepared) {
  if (prepared.replay) return stores;
  const { trips, journey, operation } = prepared.changes;
  const changed = new Map(trips.map(trip => [trip.id, trip]));
  return { ...stores,
    Trip: [...(stores.Trip || []).filter(trip => !changed.has(trip.id)), ...trips],
    RailJourney: [...(stores.RailJourney || []).filter(item => item.id !== journey.id), journey],
    RailSaveOperation: [...(stores.RailSaveOperation || []), operation],
  };
}
