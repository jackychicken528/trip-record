import test from 'node:test';
import assert from 'node:assert/strict';
import { convertRailJourney, stationOffsetOptions, linkedJourneyIsCurrent, standaloneJourney, favoriteRouteKey, isRailTrip } from '../src/lib/railJourney.js';
import { prepareRailSave, applyRailSave } from '../src/lib/railSave.js';
import { saveRailToIndexedDb, RAIL_TRANSACTION_STORES } from '../src/lib/railIndexedDb.js';
import { indexedDB, IDBObjectStore } from 'fake-indexeddb';
import { A, B, C, DAY, train, journey, request } from '../test-support/railFixtures.js';
import { exactRailStation, resolveRailStation } from '../src/lib/railStations.js';
const user = { id: 'alice', email: 'alice@example.test' };

function commit(stores, input, owner = user) {
  const prepared = prepareRailSave(stores, input, owner);
  return { stores: applyRailSave(stores, prepared), result: prepared.result };
}
function updateRequest(record, trips, result = record.journey) {
  return { operationId: crypto.randomUUID(), journeyId: record.id, expectedJourneyVersion: record.updated_date,
    expectedTrips: trips.map(trip => ({ id: trip.id, version: trip.updated_date })), payload: { ...record, journey: result }, tripName: record.title };
}

test('Eurail Z remains station-local and conversion applies DST-aware endpoint offsets and existing fare rules', () => {
  const leg = train();
  leg.start = { ...leg.start, station: 'London', country: 'United Kingdom', geocoordinates: { lat: 51.53, lon: -0.12 }, dateTimeInISO: '2026-08-14T10:00:00.000Z' };
  leg.end = { ...leg.end, station: 'Paris', country: 'France', geocoordinates: { lat: 48.88, lon: 2.35 }, dateTimeInISO: '2026-08-14T13:20:00.000Z' };
  leg.transport.type = 'Eurostar';
  leg.legReservationStatus = 'REQUIRED'; leg.prices = [{ type: 'FIRST_CLASS', amount: 38 }];
  const [{ trip, issues }] = convertRailJourney(journey([leg]));
  assert.equal(issues.length, 0);
  assert.equal(trip.departure_time, '10:00'); assert.equal(trip.arrival_time, '13:20');
  assert.equal(trip.departure_tz_offset, 1); assert.equal(trip.arrival_tz_offset, 2);
  assert.equal(trip.duration_minutes, 140); assert.equal(trip.main_category_id, 'main-high-speed-rail');
  assert.equal(trip.departure_country, 'GB'); assert.equal(trip.arrival_country, 'FR');
  assert.equal(trip.fare, '38'); assert.equal(trip.fare_currency, 'EUR');
});

test('overnight dates, ambiguous/nonexistent DST and missing coordinates require valid explicit offsets', () => {
  const leg = train(A, B, `${DAY}T23:50:00Z`, '2026-11-03T00:20:00Z');
  assert.equal(convertRailJourney(journey([leg]))[0].trip.arrival_day_offset, 1);
  const point = { dateTimeInISO: '2026-10-25T02:30:00Z', geocoordinates: A.geocoordinates };
  assert.deepEqual(stationOffsetOptions(point), [1, 2]);
  assert.deepEqual(stationOffsetOptions({ ...point, dateTimeInISO: '2026-03-29T02:30:00Z' }), []);
  const missing = train(); delete missing.start.geocoordinates;
  assert.equal(convertRailJourney(journey([missing]))[0].issues.length, 1);
  const converted = convertRailJourney(journey([missing]), null, { '0:departure': 1 });
  assert.equal(converted[0].issues.length, 0);
  assert.equal(convertRailJourney(journey([missing]), null, { '0:departure': 25 })[0].issues.length, 1);
});

test('conversion ignores transfer/check-in rows, handles missing IDs and resolves custom category identities', () => {
  const leg = train(); delete leg.start.id;
  const walk = { ...train(), type: 'STATION_CHANGE' };
  const custom = { transport_types: [{ id: 'custom-rail', name: '火車', icon: 'train', subtypes: [{ id: 'custom-sub', name: '城際', color: '#123456' }] }] };
  const entries = convertRailJourney(journey([walk, leg]), custom);
  assert.equal(entries.length, 1); assert.equal(entries[0].legIndex, 1);
  assert.equal(entries[0].trip.departure_station_id, null); assert.equal(entries[0].trip.category_id, null);
  assert.equal(entries[0].trip.category, 'Intercity'); assert.equal(entries[0].trip.main_category_id, 'custom-rail');
  assert.throws(() => convertRailJourney(journey([{ ...leg, start: {} }])), /缺少/);
});

test('conversion saves each train under its badge category instead of selecting the first configured subtype', () => {
  const settings = { transport_types: [{ id: 'rail', name: '鐵路', icon: 'train', subtypes: [
    { id: 'special', name: '特別快速' }, { id: 'express', name: 'Express Train' },
  ] }] };
  for (const [type, code, category] of [['Intercity', 'IC 1', 'Intercity'], ['Regional Express', 'RE 1', 'Express Train'],
    ['Nightjet', 'NJ 1', 'Night Train'], ['Regionalbahn', 'RB 1', 'Train'], ['ICE', 'ICE 1', 'HSR']]) {
    const leg = train(); leg.transport = { ...leg.transport, type, code };
    const [{ trip }] = convertRailJourney(journey([leg]), settings);
    assert.equal(trip.category, category);
    assert.equal(trip.category_id, category === 'Express Train' ? 'express' : null);
  }
  const leg = train(); leg.transport = { ...leg.transport, type: ' ', code: '' }; leg.trainType = 'HIGH_SPEED';
  const [{ trip }] = convertRailJourney(journey([leg]));
  assert.equal(trip.category, 'HSR'); assert.equal(trip.main_category_id, 'main-high-speed-rail');
});

test('exact station resolution ignores partial matches and refuses ambiguous names or wrong countries', () => {
  const different = { ...A, id: 'airport', station: 'Berlin Airport (Germany)' };
  assert.equal(exactRailStation([different, A], '  Berlin  ', 'DE'), A);
  assert.equal(exactRailStation([different, A], A.station), A);
  assert.equal(exactRailStation([different], 'Berlin'), null);
  assert.equal(exactRailStation([A], 'Berlin', 'GB'), null);
  assert.equal(exactRailStation([A], 'Berlin (United Kingdom)'), null);
  assert.equal(exactRailStation([A, { ...A, id: 'another' }], 'Berlin'), null);
  assert.equal(exactRailStation([{ ...A, trainStation: false }], 'Berlin'), null);
});

test('saved station IDs avoid location search and legacy stations use exact API matches', async () => {
  const signal = new AbortController().signal;
  const resolved = await resolveRailStation({ departure_station: A.station, departure_station_id: A.id }, 'departure', {
    fetchImpl: () => { throw new Error('Should not search a known station'); },
  });
  assert.equal(resolved.id, A.id);
  let calls = 0;
  const station = await resolveRailStation({ arrival_station: B.station }, 'arrival', { signal,
    fetchImpl: async (url, options) => {
      calls++;
      assert.equal(new URL(url).searchParams.get('input'), 'Hamburg');
      assert.equal(options.signal, signal);
      return { ok: true, json: async () => [{ ...B, id: 'other', station: 'Hamburg Airport (Germany)' }, B] };
    },
  });
  assert.equal(station, B); assert.equal(calls, 1);
});

test('linked saves keep untouched annotations and trash replacements without carrying bookings, seats or route files', () => {
  const initial = commit({}, request(journey([train(), train(B, C, '11:10', '12:20', 'train-2')])));
  const [first, second] = initial.result.trips;
  Object.assign(first, { notes: 'keep', seat_number: '12A', booking_pdf_url: '/booking.pdf' });
  Object.assign(second, { notes: 'original second', seat_number: '6B', kml_url: '/rail.geojson' });
  assert.equal(linkedJourneyIsCurrent(initial.result.journey, initial.stores.Trip), true);
  const revised = journey([train(), train(B, C, '12:10', '13:20', 'later')], 'revised');
  const updated = commit(initial.stores, updateRequest(initial.result.journey, initial.result.trips, revised));
  assert.equal(updated.result.trips[0].id, first.id); assert.equal(updated.result.trips[0].notes, 'keep');
  assert.equal(updated.result.trips[0].booking_pdf_url, '/booking.pdf');
  assert.notEqual(updated.result.trips[1].id, second.id); assert.equal(updated.result.trips[1].seat_number, undefined);
  assert.equal(updated.result.trips[1].kml_url, undefined);
  assert.deepEqual(updated.result.trashedTripIds, [second.id]);
  assert.equal(updated.stores.Trip.find(trip => trip.id === second.id).notes, 'original second');
});

test('idempotent retries, owner isolation, changed versions and manually edited/trashed members never overwrite saved data', () => {
  const input = request(); const initial = commit({}, input);
  assert.deepEqual(commit(initial.stores, input).result, initial.result);
  assert.equal(commit(initial.stores, input).stores.Trip.length, 1);
  assert.throws(() => commit(initial.stores, { ...input, tripName: 'different' }), /操作編號/);
  const update = updateRequest(initial.result.journey, initial.result.trips);
  assert.throws(() => commit(initial.stores, update, { id: 'bob' }), /其他視窗/);
  assert.throws(() => commit(initial.stores, { ...update, expectedTrips: [] }), /不完整/);
  const edited = structuredClone(initial.stores); edited.Trip[0].departure_time = '08:00';
  assert.equal(linkedJourneyIsCurrent(initial.result.journey, edited.Trip), false);
  assert.throws(() => commit(edited, update), /修改或移除/);
  const trashed = structuredClone(initial.stores); trashed.Trip[0].trashed_at = 'now';
  assert.throws(() => commit(trashed, update), /修改或移除/);
  const stale = structuredClone(initial.stores); stale.Trip[0].updated_date = 'newer';
  assert.throws(() => commit(stale, update), /其他視窗/);
  assert.throws(() => commit(initial.stores, request()), /相同列車/);
});

test('legacy station resolution and ordered favourite identities are explicit and shared trips remain read-only', () => {
  const trip = { id: 'old', date: DAY, departure_time: '10:00', arrival_time: '11:00', service_name: 'old', category: '普通' };
  assert.throws(() => standaloneJourney(trip, null, B), /確認/);
  assert.equal(standaloneJourney(trip, A, B).legs[0].start.id, 'A');
  assert.equal(isRailTrip(trip), true); assert.equal(isRailTrip({ ...trip, _shared: true }), false);
  assert.notEqual(favoriteRouteKey({ origin: A, destination: C, vias: [B] }), favoriteRouteKey({ origin: A, destination: C, vias: [] }));
});

async function database(t) {
  const name = crypto.randomUUID();
  const db = await new Promise((resolve, reject) => {
    const open = indexedDB.open(name, 3);
    open.onupgradeneeded = () => RAIL_TRANSACTION_STORES.forEach(store => open.result.createObjectStore(store, { keyPath: 'id' }));
    open.onsuccess = () => resolve(open.result); open.onerror = () => reject(open.error);
  });
  t.after(() => { db.close(); indexedDB.deleteDatabase(name); });
  return db;
}
function records(db, name) { return new Promise((resolve, reject) => { const read = db.transaction(name).objectStore(name).getAll(); read.onsuccess = () => resolve(read.result); read.onerror = () => reject(read.error); }); }

test('IndexedDB commits snapshot and trains together, replays receipts and aborts all writes after a store failure', async t => {
  const db = await database(t); const input = request();
  const originalPut = IDBObjectStore.prototype.put;
  IDBObjectStore.prototype.put = function (...args) { if (this.name === 'RailJourney') throw new Error('disk failed'); return originalPut.apply(this, args); };
  try { await assert.rejects(saveRailToIndexedDb(db, input, user), /disk failed/); }
  finally { IDBObjectStore.prototype.put = originalPut; }
  assert.equal((await records(db, 'Trip')).length, 0); assert.equal((await records(db, 'RailSaveOperation')).length, 0);
  const result = await saveRailToIndexedDb(db, input, user);
  assert.equal((await records(db, 'Trip')).length, 1);
  assert.deepEqual(await saveRailToIndexedDb(db, input, user), result);
  assert.equal((await records(db, 'RailJourney')).length, 1);
});

test('IndexedDB v2 upgrades without losing manual trips and a known server-read fallback chooses local before saving', async t => {
  const { loadLocalDb } = await import('../test-support/loadLocalDb.js');
  const oldFetch = globalThis.fetch; const oldDb = globalThis.indexedDB;
  globalThis.indexedDB = indexedDB;
  let posts = 0;
  globalThis.fetch = async (_url, options = {}) => { if (options.method === 'POST') posts++; throw new TypeError('server unavailable'); };
  t.after(() => { globalThis.fetch = oldFetch; globalThis.indexedDB = oldDb; });
  const previous = await new Promise((resolve, reject) => {
    const open = indexedDB.open('trip-record-local', 2);
    open.onupgradeneeded = () => ['Trip','TripSettings','TripGroup','TripShare','TripShareSubscription'].forEach(name => open.result.createObjectStore(name,{keyPath:'id'}));
    open.onerror = () => reject(open.error); open.onsuccess = () => resolve(open.result);
  });
  await new Promise((resolve, reject) => {
    const tx = previous.transaction('Trip','readwrite');
    tx.objectStore('Trip').put({ id:'manual', date:DAY, category:'普通', service_name:'Manual', departure_station:'Berlin', arrival_station:'Hamburg' });
    tx.oncomplete=resolve; tx.onerror=()=>reject(tx.error);
  });
  previous.close();
  const db = await loadLocalDb();
  assert.equal((await db.entities.Trip.list())[0].id, 'manual');
  const result = await db.railJourneys.save(request());
  assert.equal(result.trips.length, 1); assert.equal(posts, 0);
  assert.equal((await db.entities.Trip.list()).length, 2);
  const upgraded = await new Promise(resolve => { const read = indexedDB.open('trip-record-local'); read.onsuccess=()=>resolve(read.result); });
  assert.equal(upgraded.version, 3); assert.equal(upgraded.objectStoreNames.contains('RailSaveOperation'),true); upgraded.close();
});
