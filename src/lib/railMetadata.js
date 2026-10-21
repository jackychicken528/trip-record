import { t } from './i18n.js';
import { getTransportTypes } from './tripHelpers.js';

export const RAIL_TRIP_FIELDS = [
  'date', 'category', 'category_id', 'main_category_id', 'service_name',
  'departure_station', 'departure_station_id', 'departure_country', 'departure_time', 'departure_tz_offset',
  'arrival_station', 'arrival_station_id', 'arrival_country', 'arrival_time', 'arrival_tz_offset',
  'arrival_day_offset', 'duration_minutes', 'route', 'vehicle_model', 'distance_km',
  'departure_lat', 'departure_lng', 'arrival_lat', 'arrival_lng', 'fare', 'fare_currency',
];

const SCHEDULE_FIELDS = RAIL_TRIP_FIELDS.filter(field => !['fare', 'fare_currency', 'distance_km', 'route', 'vehicle_model', 'category', 'category_id', 'main_category_id'].includes(field));

export function tripScheduleKey(trip) {
  return JSON.stringify(SCHEDULE_FIELDS.map(field => trip[field] ?? null));
}

export function railLegKey(leg) {
  return JSON.stringify([leg.start?.id, leg.end?.id, leg.start?.station, leg.end?.station,
    leg.start?.dateTimeInISO?.slice(0, 16), leg.end?.dateTimeInISO?.slice(0, 16),
    leg.transport?.operatorCode || leg.transport?.operatorName,
    leg.transport?.trainNumber || leg.transport?.code]);
}

export function linkedJourneyIsCurrent(record, trips) {
  return Boolean(record?.entries?.length) && record.entries.every(entry => {
    const trip = trips.find(item => item.id === entry.trip_id);
    return trip && !trip.trashed_at && trip.rail_journey_id === record.id
      && tripScheduleKey(trip) === entry.schedule_key;
  });
}

export function isRailTrip(trip, settings) {
  if (trip?._shared || trip?.trashed_at) return false;
  if (trip?.rail_journey_id || trip?.departure_station_id) return true;
  const type = getTransportTypes(settings).find(main => main.id === trip?.main_category_id
    || main.subtypes.some(subtype => subtype.id === trip?.category_id || subtype.name === trip?.category));
  return ['train', 'train-fast', 'metro'].includes(type?.icon)
    || /鐵|鉄|新幹線|特急|急行|快速|普通|train|rail|express|intercity|metro|TGV|ICE|Eurostar/i.test(trip?.category || '');
}

export function favoriteRouteKey({ origin, destination, vias = [] }) {
  if (!origin?.id || !destination?.id || !Array.isArray(vias) || vias.some(via => !via?.id)) throw new Error(t("請從搜尋結果選取所有車站。"));
  return JSON.stringify([origin.id, ...vias.map(via => via.id), destination.id]);
}
