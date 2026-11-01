import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createServer } from 'node:http';
import {
  isUkRailTrip, ukRailTimestamp, parseRailDatetime, nextRailRefreshAt, railTripKey, railEnquiryStartsAt,
  resolveRailStation, railServiceCandidates, readRailService, formatRailTime, railTimeDayLabel,
  railEnquiryEndsAt, isRailEnquiryInWindow, railLookupErrorMessage,
} from '../src/lib/ukRailRealtime.js';
import { createUkRailRealtime } from '../server/ukRailRealtime.js';
import { tripRecordStoragePlugin } from '../server/tripRecordStoragePlugin.js';

const MINUTE = 60_000;
const trip = {
  id: 'trip-1', date: '2026-10-16', category: '普通', service_name: 'Avanti West Coast',
  departure_country: 'GB', arrival_country: 'GB', departure_station: 'London Euston', arrival_station: 'Milton Keynes Central',
  departure_time: '12:00', arrival_time: '12:35',
};
const departure = ukRailTimestamp(trip.date, trip.departure_time);
const locations = [
  { namespace: 'gb-nr', shortCode: 'EUS', longCode: 'EUSTON', description: 'London Euston' },
  { namespace: 'gb-nr', shortCode: 'MKC', longCode: 'MKNSCEN', description: 'Milton Keynes Central' },
  { namespace: 'gb-nr', shortCode: 'EDB', longCode: 'EDINBUR', description: 'Edinburgh' },
];

function fixture() {
  const meta = { uniqueIdentity: 'gb-nr:W12345:2026-10-16', namespace: 'gb-nr', identity: 'W12345', departureDate: '2026-10-16', modeType: 'TRAIN', inPassengerService: true, operator: { name: 'Avanti West Coast', code: 'VT' } };
  const start = {
    location: { shortCodes: ['EUS'], longCodes: ['EUSTON'] },
    temporalData: { scheduledCallType: 'ADVERTISED_PICK_UP', displayAs: 'CALL', departure: { scheduleAdvertised: '2026-10-16T12:00:00', realtimeForecast: '2026-10-16T12:05:00' } },
    locationMetadata: { platform: { planned: '4', actual: '5' }, allocationIndex: 0, stockBranding: 'Pendolino' },
  };
  const end = {
    location: { shortCodes: ['MKC'], longCodes: ['MKNSCEN'] },
    temporalData: { scheduledCallType: 'ADVERTISED_OPEN', displayAs: 'CALL', arrival: { scheduleAdvertised: '2026-10-16T12:35:00', realtimeForecast: '2026-10-16T12:33:00' } },
    locationMetadata: { platform: { planned: '6' } },
  };
  return {
    board: { services: [{ scheduleMetadata: meta, temporalData: start.temporalData }] },
    service: { service: { scheduleMetadata: meta, locations: [start, end], allocationData: [{ allocationIndex: 0, leadingClass: '390' }] } },
  };
}

async function setup(t, options = {}) {
  const dataDir = await mkdtemp(path.join(tmpdir(), 'trip-rtt-test-'));
  t.after(() => rm(dataDir, { recursive: true, force: true }));
  let clock = options.clock ?? departure - 4 * 60 * MINUTE;
  const calls = [];
  const data = fixture();
  const fetchImpl = async (url, config) => {
    const parsed = new URL(url);
    calls.push(parsed);
    assert.equal(parsed.origin, 'https://data.rtt.io');
    assert.equal(config.headers.Version, '2026-04-09');
    if (options.response) {
      const override = options.response(parsed, data);
      if (override) return override;
    }
    let payload;
    if (parsed.pathname === '/api/get_access_token') {
      assert.equal(config.headers.Authorization, 'Bearer test-refresh-secret');
      payload = { token: 'test-access-secret', validUntil: new Date(clock + 24 * 60 * MINUTE).toISOString() };
    } else {
      assert.equal(config.headers.Authorization, 'Bearer test-access-secret');
      if (parsed.pathname === '/data/locations_ungrouped') payload = { locations };
      else if (parsed.pathname === '/gb-nr/location') {
        assert.equal(parsed.searchParams.get('filterTo'), 'MKC');
        assert.equal(parsed.searchParams.get('timeFrom'), '2026-10-16T12:00:00');
        payload = data.board;
      } else if (parsed.pathname === '/gb-nr/service') {
        // Namespace-specific endpoint takes UID:date, not gb-nr:UID:date.
        assert.equal(parsed.searchParams.get('uniqueIdentity'), 'W12345:2026-10-16');
        payload = data.service;
      } else assert.fail(`Unexpected endpoint ${parsed.pathname}`);
    }
    return Response.json(payload);
  };
  const config = { refreshToken: 'test-refresh-secret', dataDir, fetchImpl, now: () => clock };
  return { service: createUkRailRealtime(config), config, calls, data, dataDir, setClock: value => { clock = value; } };
}

test('only UK national rail trips qualify, including renamed rail categories', () => {
  assert.equal(isUkRailTrip(trip), true);
  assert.equal(isUkRailTrip({ ...trip, departure_country: 'UK', arrival_country: 'gb' }), true);
  for (const changes of [{ departure_country: 'FR' }, { arrival_country: '' }, { trashed_at: 'now' }, { category: '地鐵' }, { service_name: 'London Underground' }, { service_name: 'DLR' }, { category: '航空' }]) {
    assert.equal(isUkRailTrip({ ...trip, ...changes }), false, JSON.stringify(changes));
  }
  assert.equal(isUkRailTrip({ ...trip, category: 'Regional', main_category_id: 'main-rail' }), true);
  assert.equal(isUkRailTrip({ ...trip, service_name: 'London Overground' }), true);
  assert.equal(isUkRailTrip({ ...trip, service_name: 'Elizabeth line' }), true);
});

test('London times respect BST, winter, DST gaps and offset-free RTT timestamps', () => {
  assert.equal(ukRailTimestamp('2026-07-01', '12:00'), Date.parse('2026-07-01T11:00:00Z'));
  assert.equal(ukRailTimestamp('2026-12-01', '12:00'), Date.parse('2026-12-01T12:00:00Z'));
  assert.equal(Number.isNaN(ukRailTimestamp('2026-03-29', '01:30')), true);
  assert.equal(Number.isNaN(ukRailTimestamp('2026-02-30', '12:00')), true);
  assert.equal(parseRailDatetime('2026-10-16T12:00:30'), departure + 30_000);
  assert.equal(parseRailDatetime('2026-10-16T12:00:00+01:00'), departure);
  assert.equal(formatRailTime('2026-07-01T11:00:00Z'), '12:00');
  assert.equal(railTimeDayLabel('2026-10-16T23:10:00Z', '2026-10-16'), '（+1 日）');
});

test('refresh schedule waits for the four-hour window before checking a train', () => {
  const startsAt = departure - 240 * MINUTE;
  assert.equal(railEnquiryStartsAt(trip), startsAt);
  assert.equal(nextRailRefreshAt(trip, null, startsAt - 1), startsAt);
  assert.equal(nextRailRefreshAt(trip, null, startsAt - 24 * 60 * MINUTE), startsAt);
  assert.equal(nextRailRefreshAt(trip, null, startsAt), startsAt);
  assert.equal(nextRailRefreshAt(trip, null, startsAt + MINUTE), startsAt + MINUTE);
  const oldCheck = { checkedAt: new Date(startsAt - MINUTE).toISOString() };
  assert.equal(nextRailRefreshAt(trip, oldCheck, startsAt), startsAt);
  assert.equal(railEnquiryStartsAt({ ...trip, departure_time: '' }), null);
});

test('refresh schedule includes initial check, two-hour and ten-minute boundaries and arrival', () => {
  const checked = at => ({ checkedAt: new Date(at).toISOString(), status: 'matched' });
  assert.equal(nextRailRefreshAt(trip, null, departure - 4 * 60 * MINUTE), departure - 4 * 60 * MINUTE);
  assert.equal(nextRailRefreshAt(trip, checked(departure - 4 * 60 * MINUTE), departure - 3 * 60 * MINUTE), departure - 120 * MINUTE);
  assert.equal(nextRailRefreshAt(trip, checked(departure - 120 * MINUTE), departure - 120 * MINUTE), departure - 110 * MINUTE);
  assert.equal(nextRailRefreshAt(trip, checked(departure - 15 * MINUTE), departure - 14 * MINUTE), departure - 10 * MINUTE);
  assert.equal(nextRailRefreshAt(trip, checked(departure - 10 * MINUTE), departure - 10 * MINUTE), departure - 9 * MINUTE);
  assert.equal(nextRailRefreshAt(trip, checked(departure), departure), departure + 10 * MINUTE);
  assert.equal(nextRailRefreshAt(trip, { ...checked(departure), arrival: { actual: true } }, departure), null);
  assert.equal(nextRailRefreshAt(trip, checked(departure), departure + 8 * 60 * MINUTE), null);
  assert.equal(nextRailRefreshAt(trip, { ...checked(departure), retryAt: departure + 60 * MINUTE }, departure), departure + 60 * MINUTE);
});

test('expired unchecked journeys are outside the polling window, preserving delayed-arrival grace', () => {
  const end = departure + 35 * MINUTE + 6 * 60 * MINUTE;
  assert.equal(railEnquiryEndsAt(trip), end);
  assert.equal(isRailEnquiryInWindow(trip, null, end), true);
  assert.equal(isRailEnquiryInWindow(trip, null, end + 1), false);
  assert.equal(nextRailRefreshAt(trip, null, end + 1), null);
  const delayed = { arrival: { time: '2026-10-16T22:00:00+01:00' } };
  assert.equal(isRailEnquiryInWindow(trip, delayed, end + MINUTE), true);
  assert.equal(isRailEnquiryInWindow({ ...trip, departure_time: '' }, null, departure), false);
});

test('missing RTT endpoints report the required server restart without exposing internal errors', () => {
  assert.match(railLookupErrorMessage({ status: 404, message: 'Unknown store' }), /重新啟動網站伺服器/);
  assert.match(railLookupErrorMessage({ status: 405 }), /重新啟動網站伺服器/);
  assert.match(railLookupErrorMessage({ status: 401 }), /重新登入/);
  assert.doesNotMatch(railLookupErrorMessage({ status: 500, message: 'private server details' }), /private/);
});

test('after departure use ten-minute updates until ten minutes before the latest expected arrival', () => {
  const result = {
    status: 'matched', checkedAt: new Date(departure).toISOString(),
    departure: { actual: true, time: '2026-10-16T12:00:00+01:00' },
    arrival: { time: '2026-10-16T13:00:00+01:00', actual: false },
  };
  assert.equal(nextRailRefreshAt(trip, result, departure), departure + 10 * MINUTE);
  result.checkedAt = new Date(departure + 45 * MINUTE).toISOString();
  assert.equal(nextRailRefreshAt(trip, result, departure + 45 * MINUTE), departure + 50 * MINUTE);
  result.checkedAt = new Date(departure + 50 * MINUTE).toISOString();
  assert.equal(nextRailRefreshAt(trip, result, departure + 50 * MINUTE), departure + 51 * MINUTE);
  result.arrival.time = '2026-10-16T13:30:00+01:00';
  assert.equal(nextRailRefreshAt(trip, result, departure + 50 * MINUTE), departure + 60 * MINUTE);
  result.arrival.actual = true;
  assert.equal(nextRailRefreshAt(trip, result, departure + 50 * MINUTE), null);
  const delayedDeparture = { checkedAt: new Date(departure).toISOString(), departure: { time: '2026-10-16T12:20:00+01:00', actual: false } };
  assert.equal(nextRailRefreshAt(trip, delayedDeparture, departure), departure + MINUTE);
});

test('station lookup accepts English names, CRS, TIPLOC, appended CRS and London aliases without guessing', () => {
  for (const name of ['London Euston', 'EUS', 'EUSTON', 'London Euston (EUS)']) assert.equal(resolveRailStation(name, locations), 'EUS');
  assert.equal(resolveRailStation('Edinburgh Waverley', locations), 'EDB');
  assert.equal(resolveRailStation('London', locations), null);
  assert.equal(resolveRailStation('Euston Square', locations), null);
  assert.equal(resolveRailStation('London Euston', [...locations, { ...locations[0], shortCode: 'ZZZ' }]), null);
});

test('timetable station names with Intl and London prefixes resolve to the RTT station', () => {
  const reference = [
    { namespace: 'gb-nr', description: 'St Pancras International', longCode: 'STPADOM' },
    { namespace: 'gb-nr', description: 'St Pancras International', shortCode: 'STP', longCode: 'STPX' },
    { namespace: 'gb-nr', description: 'St Pancras Mntce Sdg', longCode: 'STPAMCS' },
    { namespace: 'gb-nr', description: 'Ashford International', shortCode: 'AFK', longCode: 'ASHFKY' },
    { namespace: 'gb-nr', description: 'London Bridge', shortCode: 'LBG', longCode: 'LNDNBDE' },
    { namespace: 'gb-nr', description: 'Bridge', shortCode: 'BRG', longCode: 'BRIDGE' },
  ];
  for (const name of ['London St Pancras Intl', 'St Pancras', 'London St Pancras International']) assert.equal(resolveRailStation(name, reference), 'STP');
  assert.equal(resolveRailStation('Ashford Intl', reference), 'AFK');
  assert.equal(resolveRailStation('London Bridge', reference), 'LBG');
  assert.equal(resolveRailStation('London', reference), null);
});

test('Reading and Paddington resolve to their public station despite auxiliary locations with identical names', () => {
  const reference = [
    { namespace: 'gb-nr', description: 'Reading', longCode: 'RDNG4AB' },
    { namespace: 'gb-nr', description: 'Reading', longCode: 'RDNGBUS' },
    { namespace: 'gb-nr', description: 'Reading', shortCode: 'RDG', longCode: 'RDNGSTN' },
    { namespace: 'gb-nr', description: 'London Paddington', longCode: 'PADTLL' },
    { namespace: 'gb-nr', description: 'London Paddington', shortCode: 'PAD', longCode: 'PADTON' },
  ];
  assert.equal(resolveRailStation('Reading', reference), 'RDG');
  assert.equal(resolveRailStation('London Paddington', reference), 'PAD');
  assert.equal(resolveRailStation('RDNGBUS', reference), 'RDNGBUS');
  assert.equal(resolveRailStation('PADTLL', reference), 'PADTLL');
});

test('match advertised departure rather than actual time, excluding buses and freight', () => {
  const { board } = fixture();
  assert.equal(railServiceCandidates(board.services, trip).length, 1);
  assert.equal(railServiceCandidates(board.services, { ...trip, departure_time: '12:05' }).length, 0);
  for (const changes of [{ modeType: 'REPLACEMENT_BUS' }, { inPassengerService: false }, { namespace: 'other' }]) {
    const services = [{ ...board.services[0], scheduleMetadata: { ...board.services[0].scheduleMetadata, ...changes } }];
    assert.equal(railServiceCandidates(services, trip).length, 0);
  }
  const second = structuredClone(board.services[0]);
  second.scheduleMetadata.operator = { name: 'West Midlands Trains', code: 'LM' };
  assert.equal(railServiceCandidates([...board.services, second], trip).length, 1);
  assert.equal(railServiceCandidates([...board.services, second], { ...trip, service_name: 'National Rail' }).length, 2);
});

test('live data preserves planned times, platforms, early/delayed forecasts and RTT model', () => {
  const { service } = fixture();
  const original = JSON.stringify(trip);
  const result = readRailService(service, trip, 'EUS', 'MKC');
  assert.equal(result.departure.delayMinutes, 5);
  assert.equal(result.departure.platform, '5');
  assert.equal(result.departure.platformConfirmed, true);
  assert.equal(result.arrival.delayMinutes, -2);
  assert.equal(result.arrival.platformConfirmed, false);
  assert.equal(result.vehicleModel, 'Class 390');
  assert.equal(JSON.stringify(trip), original);
  service.service.locations[0].temporalData.departure.realtimeActual = '2026-10-16T12:06:00';
  assert.equal(readRailService(service, trip, 'EUS', 'MKC').departure.delayMinutes, 6);
  assert.equal(readRailService(service, trip, 'EUS', 'MKC').departure.actual, true);
  service.service.locations[0].temporalData.departure.realtimeActual = '2026-10-16T12:00:30';
  service.service.locations[1].temporalData.arrival.realtimeForecast = '2026-10-16T12:34:30';
  assert.equal(readRailService(service, trip, 'EUS', 'MKC').departure.delayMinutes, 0.5);
  assert.equal(readRailService(service, trip, 'EUS', 'MKC').arrival.delayMinutes, -0.5);
  delete service.service.allocationData;
  assert.equal(readRailService(service, trip, 'EUS', 'MKC').vehicleModel, 'Pendolino');
});

test('reject reverse direction and non-stopping destinations, and show cancellations without a time', () => {
  const { service } = fixture();
  assert.equal(readRailService(service, trip, 'MKC', 'EUS'), null);
  service.service.locations[1].temporalData.scheduledCallType = 'OPERATIONAL_ONLY';
  assert.equal(readRailService(service, trip, 'EUS', 'MKC'), null);
  service.service.locations[1].temporalData.scheduledCallType = 'ADVERTISED_OPEN';
  const event = service.service.locations[0].temporalData.departure;
  delete event.realtimeForecast;
  event.isCancelled = true;
  const result = readRailService(service, trip, 'EUS', 'MKC');
  assert.equal(result.departure.cancelled, true);
  assert.equal(result.departure.time, null);
  assert.equal(result.departure.delayMinutes, null);
});

test('cache collapses concurrent lookups and makes no enquiry before two hours', async t => {
  const ctx = await setup(t);
  const [a, b] = await Promise.all([ctx.service.lookup([trip]), ctx.service.lookup([{ ...trip, id: 'another-browser' }])]);
  assert.equal(a[trip.id].status, 'matched');
  assert.equal(b['another-browser'].status, 'matched');
  assert.equal(ctx.calls.length, 4);
  ctx.setClock(departure - 3 * 60 * MINUTE);
  await ctx.service.lookup([trip]);
  assert.equal(ctx.calls.length, 4);
  ctx.setClock(departure - 120 * MINUTE);
  await ctx.service.lookup([trip]);
  assert.equal(ctx.calls.length, 5);
  assert.equal(ctx.calls.at(-1).pathname, '/gb-nr/service');
  ctx.setClock(departure - 119 * MINUTE);
  await ctx.service.lookup([trip]);
  assert.equal(ctx.calls.length, 5);
  ctx.setClock(departure - 110 * MINUTE);
  await ctx.service.lookup([trip]);
  assert.equal(ctx.calls.length, 6);
  ctx.setClock(departure - 10 * MINUTE);
  await ctx.service.lookup([trip]);
  const count = ctx.calls.length;
  ctx.setClock(departure - 9 * MINUTE);
  await ctx.service.lookup([trip]);
  assert.equal(ctx.calls.length, count + 1);
});

test('later trains stay idle with no token, reference-data, timetable or cache writes until four hours before departure', async t => {
  const startsAt = departure - 240 * MINUTE;
  const ctx = await setup(t, { clock: startsAt - 24 * 60 * MINUTE });
  const deferred = (await ctx.service.lookup([trip]))[trip.id];
  assert.equal(deferred.status, 'scheduled');
  assert.equal(deferred.nextRefreshAt, startsAt);
  assert.equal(deferred.checkedAt, undefined);
  assert.equal(ctx.calls.length, 0);
  await assert.rejects(readFile(path.join(ctx.dataDir, 'rtt-cache.json')), { code: 'ENOENT' });
  ctx.setClock(startsAt - 1);
  assert.equal((await ctx.service.lookup([trip]))[trip.id].status, 'scheduled');
  assert.equal(ctx.calls.length, 0);
  ctx.setClock(startsAt);
  const checked = (await ctx.service.lookup([trip]))[trip.id];
  assert.equal(checked.status, 'matched');
  assert.equal(ctx.calls.length, 4);
  assert.equal(checked.nextRefreshAt, departure - 120 * MINUTE);
});

test('adding a train inside the four-hour window checks it immediately', async t => {
  const ctx = await setup(t, { clock: departure - 180 * MINUTE });
  const result = (await ctx.service.lookup([trip]))[trip.id];
  assert.equal(result.status, 'matched');
  assert.equal(ctx.calls.length, 4);
  assert.equal(result.nextRefreshAt, departure - 120 * MINUTE);
});

test('a batch of completed trips does not consume the RTT allowance needed for the current train', async t => {
  const ctx = await setup(t, { clock: departure - 10 * MINUTE });
  const historical = Array.from({ length: 22 }, (_, index) => ({ ...trip, id: `old-${index}`, date: '2026-10-15' }));
  const results = await ctx.service.lookup([...historical, trip]);
  for (const old of historical) {
    assert.equal(results[old.id].status, 'completed');
    assert.equal(results[old.id].checkedAt, undefined);
    assert.equal(results[old.id].nextRefreshAt, null);
  }
  assert.equal(results[trip.id].status, 'matched');
  assert.equal(ctx.calls.length, 4);
});

test('old checks made before the four-hour window are ignored and cannot trigger early requests', async t => {
  const startsAt = departure - 240 * MINUTE;
  const ctx = await setup(t, { clock: startsAt - 1 });
  await writeFile(path.join(ctx.dataDir, 'rtt-cache.json'), JSON.stringify({
    entries: { [railTripKey(trip)]: { status: 'not_found', checkedAt: new Date(startsAt - 60 * MINUTE).toISOString(), nextRefreshAt: null } },
  }));
  const restarted = createUkRailRealtime(ctx.config);
  assert.equal((await restarted.lookup([trip]))[trip.id].status, 'scheduled');
  assert.equal(ctx.calls.length, 0);
  ctx.setClock(startsAt);
  assert.equal((await restarted.lookup([trip]))[trip.id].status, 'matched');
  assert.equal(ctx.calls.length, 4);
});

test('persisted cache survives restart and excludes credentials', async t => {
  const ctx = await setup(t);
  await ctx.service.lookup([trip]);
  const raw = await readFile(path.join(ctx.dataDir, 'rtt-cache.json'), 'utf8');
  assert.equal(raw.includes('test-refresh-secret'), false);
  assert.equal(raw.includes('test-access-secret'), false);
  const restarted = createUkRailRealtime(ctx.config);
  assert.equal((await restarted.lookup([trip]))[trip.id].status, 'matched');
  assert.equal(ctx.calls.length, 4);
  assert.notEqual(railTripKey(trip), railTripKey({ ...trip, departure_time: '12:01' }));
});

test('station matching upgrades discard old failed matches and preserve API quota history', async t => {
  const ctx = await setup(t);
  await writeFile(path.join(ctx.dataDir, 'rtt-cache.json'), JSON.stringify({
    matchingVersion: 1, entries: { [railTripKey(trip)]: { status: 'station_not_found', checkedAt: new Date(departure - 240 * MINUTE).toISOString(), nextRefreshAt: departure - 120 * MINUTE } },
    requests: [departure - 241 * MINUTE], locations,
  }));
  const restarted = createUkRailRealtime(ctx.config);
  assert.equal((await restarted.lookup([trip]))[trip.id].status, 'matched');
  const saved = JSON.parse(await readFile(path.join(ctx.dataDir, 'rtt-cache.json'), 'utf8'));
  assert.equal(saved.matchingVersion, 3);
  assert.equal(saved.requests[0], departure - 241 * MINUTE);
});

test('unmatched and ambiguous services warn and wait until two hours before retrying', async t => {
  const ctx = await setup(t);
  ctx.data.board.services = [];
  const result = (await ctx.service.lookup([trip]))[trip.id];
  assert.equal(result.status, 'not_found');
  assert.match(result.message, /找不到/);
  assert.equal(result.nextRefreshAt, departure - 120 * MINUTE);
  ctx.setClock(departure - 3 * 60 * MINUTE);
  await ctx.service.lookup([trip]);
  assert.equal(ctx.calls.length, 3);
  ctx.setClock(departure - 120 * MINUTE);
  ctx.data.board.services = [fixture().board.services[0], fixture().board.services[0]];
  assert.equal((await ctx.service.lookup([trip]))[trip.id].status, 'ambiguous');
});

test('history, missing configuration, invalid time and ineligible trips make no API calls', async t => {
  const ctx = await setup(t);
  assert.equal((await ctx.service.lookup([{ ...trip, date: '2026-09-01' }]))[trip.id].status, 'outside_history');
  assert.equal((await ctx.service.lookup([{ ...trip, departure_time: '' }]))[trip.id].status, 'invalid');
  assert.equal((await ctx.service.lookup([{ ...trip, arrival_country: 'FR' }]))[trip.id], null);
  const unconfigured = createUkRailRealtime({ ...ctx.config, refreshToken: '' });
  assert.equal((await unconfigured.lookup([trip]))[trip.id].status, 'unavailable');
  assert.equal(ctx.calls.length, 0);
});

test('last successful live data is marked stale on network errors', async t => {
  let offline = false;
  const ctx = await setup(t, { response: url => {
    if (offline && url.pathname === '/gb-nr/service') throw new Error('network error with private details');
  } });
  const initial = (await ctx.service.lookup([trip]))[trip.id];
  offline = true;
  ctx.setClock(departure - 120 * MINUTE);
  const result = (await ctx.service.lookup([trip]))[trip.id];
  assert.equal(result.stale, true);
  assert.equal(result.status, 'matched');
  assert.equal(result.departure.time, initial.departure.time);
  assert.equal(result.updatedAt, initial.updatedAt);
  assert.notEqual(result.checkedAt, initial.checkedAt);
  assert.equal(result.message.includes('private details'), false);
});

test('an unavailable upstream causes only one network attempt for a batch of trains', async t => {
  const ctx = await setup(t, { response: () => { throw new Error('Offline'); } });
  const trips = Array.from({ length: 5 }, (_, index) => ({ ...trip, id: `batch-${index}`, service_name: `Rail ${index}` }));
  const results = await ctx.service.lookup(trips);
  assert.equal(ctx.calls.length, 1);
  for (const train of trips) {
    assert.equal(results[train.id].status, 'error');
    assert.match(results[train.id].message, /連接/);
  }
});

test('polling stops after actual arrival is reported', async t => {
  const ctx = await setup(t, { clock: departure + 30 * MINUTE });
  ctx.data.service.service.locations[0].temporalData.departure.realtimeActual = '2026-10-16T12:00:00';
  const initial = (await ctx.service.lookup([trip]))[trip.id];
  assert.equal(initial.nextRefreshAt, departure + 31 * MINUTE);
  ctx.setClock(departure + 31 * MINUTE);
  ctx.data.service.service.locations[1].temporalData.arrival.realtimeActual = '2026-10-16T12:31:00';
  const arrived = (await ctx.service.lookup([trip]))[trip.id];
  assert.equal(arrived.arrival.actual, true);
  assert.equal(arrived.nextRefreshAt, null);
  const count = ctx.calls.length;
  ctx.setClock(departure + 60 * MINUTE);
  await ctx.service.lookup([trip]);
  assert.equal(ctx.calls.length, count);
});

test('all four rolling quotas persist and block before an upstream request', async t => {
  for (const [window, limit] of [[MINUTE, 10], [60 * MINUTE, 100], [1440 * MINUTE, 1000], [10080 * MINUTE, 10000]]) {
    const ctx = await setup(t);
    const requests = Array.from({ length: limit }, (_, i) => departure - 4 * 60 * MINUTE - window + MINUTE / 2 + i);
    await writeFile(path.join(ctx.dataDir, 'rtt-cache.json'), JSON.stringify({ entries: {}, requests, locations: [] }));
    const restarted = createUkRailRealtime(ctx.config);
    const result = (await restarted.lookup([trip]))[trip.id];
    assert.equal(result.status, 'error');
    assert.match(result.message, /額度/);
    assert.equal(ctx.calls.length, 0);
  }
});

test('RTT Retry-After applies to subsequent calls and stale data', async t => {
  const ctx = await setup(t, { clock: departure - 5 * MINUTE, response: url => {
    if (url.pathname === '/gb-nr/location') return new Response('', { status: 429, headers: { 'Retry-After': '300' } });
  } });
  const result = (await ctx.service.lookup([trip]))[trip.id];
  assert.equal(result.status, 'error');
  assert.equal(result.nextRefreshAt, departure);
  const count = ctx.calls.length;
  ctx.setClock(departure - 4 * MINUTE);
  await ctx.service.lookup([trip]);
  assert.equal(ctx.calls.length, count);
});

test('dev and preview RTT endpoints require login and return sanitized data', async t => {
  for (const hook of ['configureServer', 'configurePreviewServer']) {
    const ctx = await setup(t);
    const previous = process.env.TRIP_RECORD_DATA_DIR;
    process.env.TRIP_RECORD_DATA_DIR = ctx.dataDir;
    let plugin;
    try { plugin = tripRecordStoragePlugin({ rttRefreshToken: '' }); }
    finally {
      if (previous == null) delete process.env.TRIP_RECORD_DATA_DIR;
      else process.env.TRIP_RECORD_DATA_DIR = previous;
    }
    let handler;
    plugin[hook]({ middlewares: { use: value => { handler = value; } } });
    const server = createServer((req, res) => handler(req, res, () => { res.statusCode = 404; res.end(); }));
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    t.after(() => new Promise(resolve => server.close(resolve)));
    const base = `http://127.0.0.1:${server.address().port}/api/trip-record`;
    const time = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(Date.now() + 60 * MINUTE)).map(part => [part.type, part.value]));
    const endpointTrip = { ...trip, date: `${time.year}-${time.month}-${time.day}`, departure_time: `${time.hour}:${time.minute}`, arrival_time: `${time.hour}:${time.minute}` };
    const lookup = (cookie, body = { trips: [endpointTrip] }) => fetch(`${base}/realtime/uk-rail`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) }, body: JSON.stringify(body) });
    assert.equal((await lookup()).status, 401);
    const registration = await fetch(`${base}/auth/register`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'rtt@example.test', password: 'testing-password' }) });
    const cookie = registration.headers.get('set-cookie').split(';')[0];
    const response = await lookup(cookie);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.equal((await response.json())[trip.id].status, 'unavailable');
    assert.equal((await lookup(cookie, { trips: Array(101).fill(trip) })).status, 400);
    assert.equal((await fetch(`${base}/realtime/uk-rail`, { headers: { Cookie: cookie } })).status, 405);
  }
});
