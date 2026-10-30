import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createServer } from 'node:http';
import {
  railRealtimeProvider, isUkRailTrip, isRealtimeRailTrip, railStationTimeZone, railLocalTimestamp, railDepartureTimestamp,
  railEnquiryStartsAt, formatRailTime, railTimeDayLabel, railLookupErrorMessage,
} from '../src/lib/ukRailRealtime.js';
import { trainNumbers, transitousCandidates, readTransitousTrip } from '../src/lib/transitousRail.js';
import { railPlannedSnapshot, railUpdateChanges, railUpdateNotification, railUpdateSnapshot } from '../src/lib/railUpdateNotifications.js';
import { createTransitousRailRealtime, transitousUserAgent } from '../server/transitousRailRealtime.js';
import { tripRecordStoragePlugin } from '../server/tripRecordStoragePlugin.js';

const MINUTE = 60_000;
const iso = at => new Date(at).toISOString().replace('.000Z', 'Z');
// Eurostar 9114, London St Pancras 08:16 BST → Amsterdam Centraal 13:20 CEST.
const trip = {
  id: 'eurostar', date: '2026-10-22', category: '高速鐵路', service_name: 'Eurostar 9114',
  departure_country: 'GB', arrival_country: 'NL', departure_station: 'London St Pancras International', arrival_station: 'Amsterdam Centraal',
  departure_time: '08:16', arrival_time: '13:20', departure_lat: 51.5319, departure_lng: -0.1263, arrival_lat: 52.3789, arrival_lng: 4.9003,
};
const plannedAt = Date.parse('2026-10-22T07:16:00Z');

function stop(name, lat, lon, tz, fields) {
  return { name, lat, lon, tz, pickupType: 'NORMAL', dropoffType: 'NORMAL', cancelled: false, ...fields };
}

// Mirrors Transitous responses: the same Eurostar appears once per data source.
function departuresFixture(at = plannedAt) {
  const place = fields => ({ scheduledDeparture: iso(at), departure: iso(at), pickupType: 'NORMAL', ...fields });
  return { stopTimes: [
    { mode: 'HIGHSPEED_RAIL', tripId: 'eurostar-feed-9114', tripShortName: '9114', displayName: 'EST 9114', realTime: false, place: place({}) },
    { mode: 'HIGHSPEED_RAIL', tripId: 'openov-9114', tripShortName: '9114', displayName: 'Eurostar 9114', realTime: true, place: place({ track: '10' }) },
    { mode: 'SUBURBAN', tripId: 'thameslink', tripShortName: 'TL3531', displayName: 'Thameslink', realTime: true, place: place({ track: 'B' }) },
    { mode: 'SUBWAY', tripId: 'tube', tripShortName: '9114', realTime: false, place: place({}) },
    { mode: 'HIGHSPEED_RAIL', tripId: 'arriving-9113', tripShortName: '9113', realTime: false, place: place({ pickupType: 'NOT_ALLOWED' }) },
  ] };
}

function tripFixture(at = plannedAt, { tripId = 'openov-9114', number = '9114', cancelled = false } = {}) {
  return { legs: [{
    tripId, tripShortName: number, displayName: `EST ${number}`, agencyName: 'Eurostar', cancelled,
    from: stop('St-Pancras-International', 51.5314, -0.1261, 'Europe/London', {
      scheduledDeparture: iso(at), departure: iso(at + 5 * MINUTE), departureTimestampReason: 'PREDICTED', track: '10', dropoffType: 'NOT_ALLOWED',
    }),
    intermediateStops: [
      stop('Bruxelles-Midi', 50.8354, 4.3357, 'Europe/Brussels', { scheduledArrival: iso(at + 117 * MINUTE), scheduledDeparture: iso(at + 126 * MINUTE), arrivalTimestampReason: 'NO_RT_DATA' }),
      stop('Rotterdam-Centraal', 51.9237, 4.4705, 'Europe/Amsterdam', { scheduledArrival: iso(at + 196 * MINUTE), scheduledDeparture: iso(at + 201 * MINUTE) }),
    ],
    to: stop('Amsterdam-Centraal', 52.3791, 4.9003, 'Europe/Amsterdam', {
      scheduledArrival: iso(at + 244 * MINUTE), arrival: iso(at + 250 * MINUTE), arrivalTimestampReason: 'PREDICTED',
      scheduledTrack: '15', track: '15b', pickupType: 'NOT_ALLOWED',
    }),
  }] };
}

async function setup(t, { clock = plannedAt - 60 * MINUTE, respond } = {}) {
  const dataDir = await mkdtemp(path.join(tmpdir(), 'transitous-'));
  t.after(() => rm(dataDir, { recursive: true, force: true }));
  const calls = [];
  let time = clock;
  const fetchImpl = async (url, config) => {
    const parsed = new URL(url);
    calls.push({ path: parsed.pathname, params: Object.fromEntries(parsed.searchParams), headers: config.headers });
    const result = respond ? await respond(parsed) : (parsed.pathname.endsWith('/stoptimes') ? departuresFixture() : tripFixture());
    if (result instanceof Response) return result;
    return new Response(JSON.stringify(result), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  const config = { dataDir, fetchImpl, now: () => time, apiUrl: 'https://transitous.test/' };
  return { service: createTransitousRailRealtime(config), config, calls, dataDir, setClock: value => { time = value; } };
}

test('domestic GB trains use RTT while Eurostar and continental trains use Transitous', () => {
  assert.equal(railRealtimeProvider({ ...trip, departure_country: 'UK', arrival_country: 'GB' }), 'rtt');
  assert.equal(railRealtimeProvider(trip), 'transitous');
  assert.equal(railRealtimeProvider({ ...trip, departure_country: 'DE', arrival_country: 'AT' }), 'transitous');
  assert.equal(railRealtimeProvider({ ...trip, departure_country: 'JP', arrival_country: 'JP' }), null);
  assert.equal(railRealtimeProvider({ ...trip, service_name: 'Paris Metro 4' }), null);
  assert.equal(railRealtimeProvider({ ...trip, category: '航空' }), null);
  assert.equal(railRealtimeProvider({ ...trip, trashed_at: '2026-10-01T00:00:00Z' }), null);
  assert.equal(isUkRailTrip(trip), false);
  assert.equal(isRealtimeRailTrip(trip), true);
});

test('station zones prefer explicit offsets, then coordinates, then the country, and RTT stays in London', () => {
  assert.equal(railStationTimeZone(trip, 'departure'), 'Europe/London');
  assert.equal(railStationTimeZone(trip, 'arrival'), 'Europe/Amsterdam');
  assert.equal(railStationTimeZone({ ...trip, arrival_tz_offset: 2 }, 'arrival'), 120);
  assert.equal(railStationTimeZone({ ...trip, arrival_lat: null, arrival_lng: null }, 'arrival'), 'Europe/Berlin');
  assert.equal(railStationTimeZone({ ...trip, arrival_country: 'GB', departure_tz_offset: 9 }, 'departure'), 'Europe/London');
  assert.equal(railDepartureTimestamp(trip), plannedAt);
  assert.equal(railEnquiryStartsAt(trip), plannedAt - 240 * MINUTE);
});

test('local station times handle DST gaps, repeated hours and fixed offsets', () => {
  assert.equal(railLocalTimestamp('2026-07-01', '12:00', 'Europe/Paris'), Date.parse('2026-07-01T10:00:00Z'));
  assert.equal(railLocalTimestamp('2026-12-01', '12:00', 'Europe/Paris'), Date.parse('2026-12-01T11:00:00Z'));
  assert.equal(railLocalTimestamp('2026-10-25', '02:30', 'Europe/Paris'), Date.parse('2026-10-25T00:30:00Z'));
  assert.ok(Number.isNaN(railLocalTimestamp('2026-03-29', '02:30', 'Europe/Paris')));
  assert.equal(railLocalTimestamp('2026-07-01', '12:00', 330), Date.parse('2026-07-01T06:30:00Z'));
  assert.equal(formatRailTime('2026-10-22T11:20:00Z', 'Europe/Amsterdam'), '13:20');
  assert.equal(formatRailTime('2026-10-22T11:20:00Z'), '12:20');
  assert.equal(formatRailTime('2026-10-22T11:20:00Z', 120), '13:20');
  assert.equal(railTimeDayLabel('2026-10-22T23:30:00Z', '2026-10-22', 'Europe/Berlin'), '（+1 日）');
  assert.equal(railTimeDayLabel('2026-10-22T23:30:00Z', '2026-10-22', 'Europe/London'), '（+1 日）');
  assert.equal(railTimeDayLabel('2026-10-22T22:30:00Z', '2026-10-22', 'Europe/London'), '');
  assert.match(railLookupErrorMessage({ status: 404 }, 'transitous'), /重新啟動網站伺服器/);
  assert.match(railLookupErrorMessage({ status: 500 }, 'transitous'), /Transitous/);
});

test('departure candidates match the minute and train number, excluding metro, alighting-only and duplicate sources', () => {
  assert.deepEqual(trainNumbers('ICE 0123 / RB68'), ['123', '68']);
  const candidates = transitousCandidates(departuresFixture().stopTimes, trip, plannedAt);
  assert.deepEqual(candidates.map(item => item.tripId), ['openov-9114']);
  const unnumbered = transitousCandidates(departuresFixture().stopTimes, { ...trip, service_name: 'Eurostar' }, plannedAt);
  assert.deepEqual(unnumbered.map(item => item.tripId).sort(), ['openov-9114', 'thameslink']);
  assert.deepEqual(transitousCandidates(departuresFixture().stopTimes, trip, plannedAt + 5 * MINUTE), []);
});

test('trip details give live times, platforms and station zones for the departure and destination', () => {
  const matched = readTransitousTrip(tripFixture(), trip, plannedAt);
  assert.equal(matched.status, 'matched');
  assert.equal(matched.provider, 'transitous');
  assert.equal(matched.trainName, 'EST 9114');
  assert.deepEqual(matched.departure, {
    scheduled: '2026-10-22T07:16:00.000Z', time: '2026-10-22T07:21:00.000Z', actual: false, delayMinutes: 5,
    platform: '10', platformConfirmed: true, cancelled: false, timeZone: 'Europe/London',
  });
  assert.equal(matched.arrival.scheduled, '2026-10-22T11:20:00.000Z');
  assert.equal(matched.arrival.platform, '15b');
  assert.equal(matched.arrival.timeZone, 'Europe/Amsterdam');
  // Intermediate stations with no live data keep only the timetable.
  const brussels = readTransitousTrip(tripFixture(), { ...trip, arrival_station: 'Bruxelles-Midi', arrival_lat: null, arrival_lng: null, arrival_time: '' }, plannedAt);
  assert.equal(brussels.arrival.time, null);
  assert.equal(brussels.arrival.platform, null);
});

test('destination matching uses coordinates, then names, then the local arrival time', () => {
  const noCoordinates = { ...trip, arrival_lat: null, arrival_lng: null };
  assert.equal(readTransitousTrip(tripFixture(), noCoordinates, plannedAt).arrival.scheduled, '2026-10-22T11:20:00.000Z');
  const translatedName = { ...noCoordinates, arrival_station: 'Rotterdam Central', arrival_time: '12:32' };
  assert.equal(readTransitousTrip(tripFixture(), translatedName, plannedAt).arrival.scheduled, '2026-10-22T10:32:00.000Z');
  assert.equal(readTransitousTrip(tripFixture(), { ...noCoordinates, arrival_station: 'Köln Hbf', arrival_time: '14:00' }, plannedAt), null);
  // Reverse direction: the destination is before the departure call.
  const reverse = { ...trip, arrival_station: 'Bruxelles-Midi', arrival_lat: 50.8354, arrival_lng: 4.3357, arrival_time: '' };
  assert.equal(readTransitousTrip(tripFixture(), reverse, plannedAt + 201 * MINUTE), null);
  const cancelled = readTransitousTrip(tripFixture(plannedAt, { cancelled: true }), trip, plannedAt);
  assert.equal(cancelled.departure.cancelled, true);
  assert.equal(cancelled.arrival.cancelled, true);
});

test('push notifications show Transitous times in each station zone', () => {
  const matched = readTransitousTrip(tripFixture(), trip, plannedAt);
  const changes = railUpdateChanges(railPlannedSnapshot(matched), railUpdateSnapshot(matched));
  assert.ok(changes.some(change => change.field === 'platform' && change.after === '10'));
  const message = railUpdateNotification(trip, matched, changes, 'en');
  assert.match(message.body, /08:16/);
  assert.match(message.body, /13:20/);
  assert.match(message.title, /Eurostar 9114/);
});

test('lookups stay idle before the four-hour window, then match with one departure and one trip request', async t => {
  const ctx = await setup(t, { clock: plannedAt - 5 * 60 * MINUTE });
  assert.equal((await ctx.service.lookup([trip])).eurostar.status, 'scheduled');
  assert.equal(ctx.calls.length, 0);
  ctx.setClock(plannedAt - 60 * MINUTE);
  const result = (await ctx.service.lookup([trip])).eurostar;
  assert.equal(result.status, 'matched');
  assert.equal(result.serviceId, 'openov-9114');
  assert.deepEqual(ctx.calls.map(call => call.path), ['/api/v5/stoptimes', '/api/v5/trip']);
  assert.equal(ctx.calls[0].params.center, '51.5319,-0.1263');
  assert.equal(ctx.calls[0].params.radius, '600');
  assert.equal(ctx.calls[0].params.time, '2026-10-22T07:15:00.000Z');
  assert.match(ctx.calls[0].headers['User-Agent'], /^trip-record\/\S+ \(https:\/\/github\.com\/jackychicken528\/trip-record\)$/);
  assert.equal(transitousUserAgent('mailto:rail@example.test'), transitousUserAgent('rail@example.test'));
  assert.match(transitousUserAgent('mailto:rail@example.test'), /\(rail@example\.test\)$/);
  // Cached until the refresh profile says the next check is due.
  await ctx.service.lookup([trip]);
  assert.equal(ctx.calls.length, 2);
  ctx.setClock(result.nextRefreshAt);
  assert.equal((await ctx.service.lookup([trip])).eurostar.status, 'matched');
  assert.deepEqual(ctx.calls.slice(2).map(call => call.path), ['/api/v5/trip']);
  const saved = JSON.parse(await readFile(path.join(ctx.dataDir, 'transitous-cache.json'), 'utf8'));
  assert.equal(Object.values(saved.entries)[0].serviceId, 'openov-9114');
});

test('trips without coordinates resolve the departure station by name, including other sources nearby', async t => {
  const ctx = await setup(t, { respond: url => {
    if (url.pathname === '/api/v1/geocode') return [{ id: 'bus-stop', modes: ['BUS'] }, { id: 'gb-great-britain_910GSTPX', modes: ['REGIONAL_RAIL'] }];
    return url.pathname.endsWith('/stoptimes') ? departuresFixture() : tripFixture();
  } });
  const result = (await ctx.service.lookup([{ ...trip, departure_lat: null, departure_lng: null }])).eurostar;
  assert.equal(result.status, 'matched');
  assert.deepEqual(ctx.calls.map(call => call.path), ['/api/v1/geocode', '/api/v5/stoptimes', '/api/v5/trip']);
  assert.equal(ctx.calls[1].params.stopId, 'gb-great-britain_910GSTPX');
  assert.equal(ctx.calls[1].params.radius, '600');
});

test('unknown stations, missing trains and ambiguous services are reported without guessing', async t => {
  const missing = await setup(t, { respond: url => (url.pathname === '/api/v1/geocode' ? [] : { stopTimes: [] }) });
  assert.equal((await missing.service.lookup([{ ...trip, departure_lat: null, departure_lng: null }])).eurostar.status, 'station_not_found');
  assert.equal((await missing.service.lookup([{ ...trip, id: 'second', departure_time: '08:17' }])).second.status, 'not_found');
  const ambiguous = await setup(t, { respond: url => {
    if (url.pathname.endsWith('/stoptimes')) return departuresFixture();
    const id = url.searchParams.get('tripId');
    return tripFixture(plannedAt, { tripId: id, number: id === 'thameslink' ? '3531' : '9114' });
  } });
  assert.equal((await ambiguous.service.lookup([{ ...trip, service_name: 'Eurostar' }])).eurostar.status, 'ambiguous');
});

test('rate limiting keeps the last data, marks it stale and blocks further requests until Retry-After', async t => {
  let limited = false;
  const ctx = await setup(t, { respond: url => {
    if (limited) return new Response('', { status: 429, headers: { 'Retry-After': '300' } });
    return url.pathname.endsWith('/stoptimes') ? departuresFixture() : tripFixture();
  } });
  const first = (await ctx.service.lookup([trip])).eurostar;
  limited = true;
  ctx.setClock(first.nextRefreshAt);
  const stale = (await ctx.service.lookup([trip])).eurostar;
  assert.equal(stale.status, 'matched');
  assert.equal(stale.stale, true);
  assert.equal(stale.departure.platform, '10');
  assert.ok(stale.retryAt >= first.nextRefreshAt + 300_000);
  const calls = ctx.calls.length;
  await ctx.service.lookup([{ ...trip, id: 'other', departure_time: '08:20' }]);
  assert.equal(ctx.calls.length, calls);
});

test('the rail endpoint sends GB trains to RTT and other European trains to Transitous', async t => {
  const dataDir = await mkdtemp(path.join(tmpdir(), 'rail-endpoint-'));
  t.after(() => rm(dataDir, { recursive: true, force: true }));
  const previous = process.env.TRIP_RECORD_DATA_DIR;
  process.env.TRIP_RECORD_DATA_DIR = dataDir;
  const departure = Math.ceil((Date.now() + 60 * MINUTE) / MINUTE) * MINUTE;
  const transitousCalls = [];
  let plugin;
  try {
    plugin = tripRecordStoragePlugin({ rttRefreshToken: '', transitousFetch: async url => {
      transitousCalls.push(url);
      const body = new URL(url).pathname.endsWith('/stoptimes') ? departuresFixture(departure) : tripFixture(departure);
      return new Response(JSON.stringify(body), { status: 200 });
    } });
  } finally {
    if (previous == null) delete process.env.TRIP_RECORD_DATA_DIR;
    else process.env.TRIP_RECORD_DATA_DIR = previous;
  }
  let handler;
  plugin.configureServer({ middlewares: { use: value => { handler = value; } } });
  const server = createServer((req, res) => handler(req, res, () => { res.statusCode = 404; res.end(); }));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}/api/trip-record`;
  const registration = await fetch(`${base}/auth/register`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'rail@example.test', password: 'testing-password' }) });
  const cookie = registration.headers.get('set-cookie').split(';')[0];
  const local = new Date(departure + 60 * MINUTE).toISOString(); // Fixed offsets keep the test independent of DST.
  const eurostar = { ...trip, date: local.slice(0, 10), departure_time: local.slice(11, 16), departure_tz_offset: 1, arrival_time: '', arrival_lat: 52.3791 };
  const domestic = { ...eurostar, id: 'domestic', arrival_country: 'GB', arrival_station: 'Ebbsfleet International' };
  const response = await fetch(`${base}/realtime/rail`, { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookie }, body: JSON.stringify({ trips: [eurostar, domestic] }) });
  assert.equal(response.status, 200);
  const results = await response.json();
  assert.equal(results.eurostar.status, 'matched');
  assert.equal(results.eurostar.provider, 'transitous');
  assert.equal(results.domestic.status, 'unavailable');
  assert.ok(transitousCalls.every(url => url.startsWith('https://api.transitous.org/api/')));
});
