import { normalizeRailStation } from './ukRailRealtime.js';

// Pure helpers for reading Transitous (MOTIS) departures and trips. Shared
// with server/transitousRailRealtime.js: keep Node-safe.
const MINUTE = 60_000;
export const TRANSITOUS_RAIL_MODES = ['HIGHSPEED_RAIL', 'LONG_DISTANCE', 'NIGHT_RAIL', 'REGIONAL_RAIL', 'SUBURBAN'];
const LIVE_REASONS = new Set(['OBSERVED', 'PREDICTED', 'PROPAGATED']);
const ARRIVAL_RADIUS_METRES = 1500;

export function trainNumbers(value) {
  return [...new Set((String(value || '').match(/\d+/g) || []).map(number => number.replace(/^0+(?=\d)/, '')))];
}

function stopTimeNumbers(stopTime) {
  return trainNumbers([stopTime.tripShortName, stopTime.displayName].filter(Boolean).join(' '));
}

function sameMinute(value, timestamp) {
  const time = Date.parse(value);
  return Number.isFinite(time) && Math.abs(time - timestamp) < MINUTE;
}

function stationName(value) {
  return normalizeRailStation(String(value || '').replace(/\s*\([^)]*\)\s*/g, ' '));
}

function similarStations(a, b) {
  const left = stationName(a);
  const right = stationName(b);
  if (left.length < 3 || right.length < 3) return false;
  return left === right || (Math.min(left.length, right.length) >= 4 && (left.includes(right) || right.includes(left)));
}

function distanceMetres(lat1, lng1, lat2, lng2) {
  const rad = Math.PI / 180;
  const a = Math.sin((lat2 - lat1) * rad / 2) ** 2
    + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin((lng2 - lng1) * rad / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.sqrt(a));
}

export function tripCoordinate(trip, activity) {
  const lat = trip?.[`${activity}_lat`];
  const lng = trip?.[`${activity}_lng`];
  if (lat === '' || lat == null || lng === '' || lng == null) return null;
  const point = [Number(lat), Number(lng)];
  return point.every(Number.isFinite) && Math.abs(point[0]) <= 90 && Math.abs(point[1]) <= 180 ? point : null;
}

// Departures at the planned minute, narrowed by the train number in the trip's
// service name. The same train can appear once per data source, so candidates
// are grouped by train number and the source with live data is preferred.
export function transitousCandidates(stopTimes, trip, plannedAt) {
  const near = (stopTimes || []).filter(item => TRANSITOUS_RAIL_MODES.includes(item.mode)
    && item.place?.pickupType !== 'NOT_ALLOWED' && sameMinute(item.place?.scheduledDeparture, plannedAt));
  const wanted = trainNumbers(trip.service_name);
  const specific = wanted.length ? near.filter(item => stopTimeNumbers(item).some(number => wanted.includes(number))) : [];
  const groups = new Map();
  for (const item of specific.length ? specific : near) {
    const key = stopTimeNumbers(item)[0] || item.tripId;
    const best = groups.get(key);
    const rank = value => (value.realTime ? 2 : 0) + (value.place?.track ? 1 : 0);
    if (!best || rank(item) > rank(best)) groups.set(key, item);
  }
  return [...groups.values()];
}

function transitousEvent(place, activity, leg) {
  const suffix = activity === 'departure' ? 'Departure' : 'Arrival';
  const reason = place[`${activity}TimestampReason`];
  const live = LIVE_REASONS.has(reason);
  const scheduledAt = Date.parse(place[`scheduled${suffix}`]);
  const liveAt = live ? Date.parse(place[activity]) : NaN;
  const scheduled = Number.isFinite(scheduledAt) ? new Date(scheduledAt).toISOString() : null;
  const time = Number.isFinite(liveAt) ? new Date(liveAt).toISOString() : null;
  const platform = place.track || place.scheduledTrack || null;
  return {
    scheduled, time, actual: Boolean(time) && reason === 'OBSERVED',
    delayMinutes: time && scheduled ? (liveAt - scheduledAt) / MINUTE : null,
    platform, platformConfirmed: Boolean(platform) && live && Boolean(place.track),
    cancelled: place.cancelled === true || leg.cancelled === true || leg.tripCancelled === true,
    timeZone: place.tz || null,
  };
}

// Finds the trip's departure and destination calls within a Transitous trip
// response. The destination is matched by coordinates, then by name, then by
// the planned local arrival time in the station's own zone.
export function readTransitousTrip(itinerary, trip, plannedAt) {
  const leg = (itinerary?.legs || []).find(item => item.tripId);
  if (!leg) return null;
  const stops = [leg.from, ...(leg.intermediateStops || []), leg.to].filter(Boolean);
  const depIndex = stops.findIndex(stop => sameMinute(stop.scheduledDeparture, plannedAt));
  if (depIndex < 0) return null;
  const target = tripCoordinate(trip, 'arrival');
  const localArrival = stop => {
    try {
      return new Intl.DateTimeFormat('en-GB', { timeZone: stop.tz || 'UTC', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
        .format(new Date(stop.scheduledArrival));
    } catch { return null; }
  };
  let best = null;
  let bestScore = 0;
  for (const stop of stops.slice(depIndex + 1)) {
    if (!stop.scheduledArrival || stop.dropoffType === 'NOT_ALLOWED') continue;
    let score = 0;
    if (target && Number.isFinite(stop.lat) && Number.isFinite(stop.lon)
      && distanceMetres(target[0], target[1], stop.lat, stop.lon) <= ARRIVAL_RADIUS_METRES) score += 2;
    if (similarStations(stop.name, trip.arrival_station)) score += 2;
    if (trip.arrival_time && localArrival(stop) === trip.arrival_time) score += 1;
    if (score > bestScore) { best = stop; bestScore = score; }
  }
  if (!best) return null;
  return {
    status: 'matched', provider: 'transitous', serviceId: leg.tripId,
    operator: leg.agencyName || '', trainName: leg.displayName || leg.tripShortName || '',
    departure: transitousEvent(stops[depIndex], 'departure', leg),
    arrival: transitousEvent(best, 'arrival', leg),
    vehicleModel: null,
  };
}
