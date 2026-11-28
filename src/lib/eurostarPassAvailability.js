import { stationWallClockToUtc, transitousGet, utcToStationWallClock } from './railPlanner/transitous.js';

// Batch view of Eurostar pass-holder seats between London St Pancras and the
// three main continental terminals. Availability comes from B-Europe through
// the Trip Record server; B-Europe leaves out trains whose pass quota is sold
// out, so the full day's timetable comes from Transitous and every train that
// B-Europe did not return is shown as not available.

export const EUROSTAR_PASS_PATH = '/api/trip-record/rail/eurostar-pass';
export const BEUROPE_PASS_URL = 'https://www.b-europe.com/EN/Booking/Pass#TravelWish';

export const EUROSTAR_LONDON = {
  code: 'GBSPX', name: 'London St Pancras', lat: 51.5317, lon: -0.1262, timeZone: 'Europe/London',
};
export const EUROSTAR_DESTINATIONS = [
  { code: 'FRPNO', name: 'Paris Nord', city: '巴黎', lat: 48.8809, lon: 2.3553, timeZone: 'Europe/Paris' },
  { code: 'BEBMI', name: 'Bruxelles-Midi', city: '布魯塞爾', lat: 50.8357, lon: 4.3365, timeZone: 'Europe/Brussels' },
  { code: 'NLASC', name: 'Amsterdam Centraal', city: '阿姆斯特丹', lat: 52.3791, lon: 4.9003, timeZone: 'Europe/Amsterdam' },
];

const MAX_TIMETABLE_PAGES = 4;

/** The ordered origin/destination pair for one column. */
export function eurostarLeg(direction, destination) {
  return direction === 'to-london'
    ? { from: destination, to: EUROSTAR_LONDON }
    : { from: EUROSTAR_LONDON, to: destination };
}

function trainNumber(leg) {
  const candidates = [leg?.tripShortName, leg?.displayName, leg?.routeShortName];
  for (const value of candidates) {
    const match = String(value || '').match(/(?:^|\D)(9\d{3})(?:\D|$)/);
    if (match) return match[1];
  }
  return null;
}

function isEurostarLeg(leg) {
  return /eurostar/i.test(`${leg?.agencyName || ''} ${leg?.agencyId || ''} ${leg?.displayName || ''}`)
    || /^EST\b/i.test(String(leg?.displayName || ''));
}

/**
 * Direct Eurostar trains leaving on `date` (origin wall-clock) from a MOTIS
 * plan response, as `{ train, departure, arrival, arrivalNextDay }` in each
 * station's local time.
 */
export function eurostarTrainsFromPlan(payload, date, fromZone, toZone) {
  const trains = [];
  for (const itinerary of payload?.itineraries || []) {
    const rides = (itinerary?.legs || []).filter(leg => leg?.mode && leg.mode !== 'WALK');
    if (rides.length !== 1 || !isEurostarLeg(rides[0])) continue;
    const ride = rides[0];
    const train = trainNumber(ride);
    const departure = utcToStationWallClock(ride.startTime, fromZone);
    const arrival = utcToStationWallClock(ride.endTime, toZone);
    if (!train || !departure || !arrival || departure.slice(0, 10) !== date) continue;
    trains.push({
      train,
      departure: departure.slice(11, 16),
      arrival: arrival.slice(11, 16),
      arrivalNextDay: arrival.slice(0, 10) > date,
    });
  }
  return trains;
}

function lastDepartureDate(payload, fromZone) {
  const itineraries = payload?.itineraries || [];
  const last = itineraries[itineraries.length - 1];
  return last ? utcToStationWallClock(last.startTime, fromZone)?.slice(0, 10) ?? null : null;
}

/**
 * Full-day direct Eurostar timetable between two stations from Transitous.
 * @param {{ from: any, to: any, date: string, signal?: AbortSignal, fetchImpl?: typeof fetch }} options
 */
export async function fetchEurostarTimetable({ from, to, date, signal, fetchImpl }) {
  const start = stationWallClockToUtc(`${date}T00:00:00Z`, from.timeZone);
  if (!start) throw new Error('日期無效。');
  const base = {
    fromPlace: `${from.lat},${from.lon}`,
    toPlace: `${to.lat},${to.lon}`,
    time: start,
    arriveBy: 'false',
    timetableView: 'true',
    searchWindow: '86400',
    numItineraries: '20',
    maxTransfers: '0',
    transitModes: 'HIGHSPEED_RAIL,LONG_DISTANCE',
  };
  const trains = new Map();
  let cursor = null;
  for (let page = 0; page < MAX_TIMETABLE_PAGES; page += 1) {
    const response = await transitousGet('plan', cursor ? { ...base, pageCursor: cursor } : base, { signal, fetchImpl });
    if (!response.ok) throw new Error('暫時無法取得 Eurostar 時刻表。');
    const payload = await response.json();
    for (const train of eurostarTrainsFromPlan(payload, date, from.timeZone, to.timeZone)) {
      if (!trains.has(train.train)) trains.set(train.train, train);
    }
    const lastDate = lastDepartureDate(payload, from.timeZone);
    cursor = payload?.nextPageCursor;
    if (!cursor || !lastDate || lastDate > date) break;
  }
  return [...trains.values()].sort((a, b) => a.departure.localeCompare(b.departure));
}

async function errorMessage(response, fallback) {
  try {
    const payload = await response.json();
    if (payload?.error) return String(payload.error);
  } catch {
    // Use the fallback below.
  }
  return fallback;
}

/**
 * Pass-holder availability for one direction/terminal from the server relay.
 * @param {{ from: any, to: any, date: string, travelClass: number, signal?: AbortSignal, fetchImpl?: typeof fetch }} options
 */
export async function fetchPassAvailability({ from, to, date, travelClass, signal, fetchImpl = fetch }) {
  const params = new URLSearchParams({ from: from.code, to: to.code, date, class: String(travelClass) });
  let response;
  try {
    response = await fetchImpl(`${EUROSTAR_PASS_PATH}?${params}`, { signal, headers: { Accept: 'application/json' } });
  } catch (error) {
    if (error?.name === 'AbortError') throw error;
    throw new Error('暫時無法連接伺服器，請稍後再試。');
  }
  const json = /json/i.test(response.headers.get('content-type') ?? '');
  if ([401, 404, 405].includes(response.status) || !json) {
    throw new Error('Eurostar 通行證座位查詢需要內建伺服器模式。');
  }
  if (!response.ok) throw new Error(await errorMessage(response, 'B-Europe 暫時無法提供班次，請稍後再試。'));
  return response.json();
}

function minutesOf(time) {
  const match = String(time || '').match(/^(\d{1,2}):(\d{2})$/);
  return match ? Number(match[1]) * 60 + Number(match[2]) : Number.POSITIVE_INFINITY;
}

/**
 * Merges each terminal's timetable and availability into rows keyed by train
 * number: Brussels and Amsterdam share trains, Paris has its own.
 *
 * `columns` is `[{ code, timetable, availability }]`; `timetable` is the
 * Transitous train list or null, `availability` the relay answer or null.
 * Cell status: `available`, `sold-out`, `not-yet`, `unavailable` (in the
 * timetable but not offered at the pass fare) or `pending`.
 */
export function buildPassAvailabilityRows(columns, direction) {
  const rows = new Map();
  for (const column of columns) {
    const offered = new Map((column.availability?.trains || []).map(train => [train.train, train]));
    const scheduled = column.timetable || [];
    const numbers = new Set([...scheduled.map(train => train.train), ...offered.keys()]);
    for (const number of numbers) {
      const timetableTrain = scheduled.find(train => train.train === number);
      const offer = offered.get(number);
      const base = offer || timetableTrain;
      let status = 'pending';
      if (offer) status = offer.status;
      else if (column.availability) status = 'unavailable';
      const cell = {
        departure: base.departure,
        arrival: base.arrival,
        arrivalNextDay: Boolean(base.arrivalNextDay),
        status,
        priceLabel: offer?.priceLabel ?? null,
        lowSeats: Boolean(offer?.lowSeats),
      };
      if (!rows.has(number)) rows.set(number, { train: number, cells: {} });
      rows.get(number).cells[column.code] = cell;
    }
  }
  // Rows sort by the London end, which every terminal of one train shares.
  const londonMinutes = row => Math.min(...Object.values(row.cells)
    .map(cell => minutesOf(direction === 'to-london' ? cell.arrival : cell.departure)
      + (direction === 'to-london' && cell.arrivalNextDay ? 1440 : 0)));
  return [...rows.values()].sort((a, b) => londonMinutes(a) - londonMinutes(b) || a.train.localeCompare(b.train));
}
