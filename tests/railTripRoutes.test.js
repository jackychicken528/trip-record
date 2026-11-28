import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanStationName, convertRailJourney } from '../src/lib/railJourney.js';
import { railLegKey } from '../src/lib/railMetadata.js';
import { tripScheduleKey } from '../src/lib/railMetadata.js';
import { prepareRailSave } from '../src/lib/railSave.js';
import { findPreviousRoute, generateRailRouteFiles, legRouteMode, legRouteRequest } from '../src/lib/railTripRoutes.js';
import { A, B, C, train, journey, request } from '../test-support/railFixtures.js';

const user = { id: 'alice', email: 'alice@example.test' };

const withMode = (mode, extra = {}, id = 'train-1') => { const leg = train(A, B, '10:00', '11:00', id); leg.transport = { ...leg.transport, mode, ...extra }; return leg; };

test('saved trips use the category of their result badge', () => {
  for (const [mode, code, category] of [['HIGHSPEED_RAIL', 'ICE 1', 'HSR'], ['LONG_DISTANCE', 'IC 1', 'Intercity'],
    ['NIGHT_RAIL', 'NJ 1', 'Night Train'], [undefined, 'RE 1', 'Express'], ['REGIONAL_RAIL', 'RB 1', 'Train'],
    ['SUBWAY', 'U1', 'Metro'], ['TRAM', '12', 'Metro'], ['BUS', '91', 'Bus'], ['COACH', 'FLX', 'Bus'], ['FERRY', 'F1', 'Ferry']]) {
    const [{ trip }] = convertRailJourney(journey([withMode(mode, { code })]));
    assert.equal(trip.category, category, `${mode} ${code}`);
  }
  const [{ trip: tube }] = convertRailJourney(journey([withMode('SUBWAY', { code: 'U1' })]));
  assert.equal(tube.main_category_id, 'main-city-rail');
});

test('saved station names drop special characters, keep hyphens and name St Pancras consistently', () => {
  assert.equal(cleanStationName('Frankfurt (Main) Hbf'), 'Frankfurt Main Hbf');
  assert.equal(cleanStationName("London King's Cross"), 'London Kings Cross');
  assert.equal(cleanStationName('St. Pancras – Int’l'), 'London St Pancras Intl');
  assert.equal(cleanStationName('St-Pancras-International'), 'London St Pancras Intl');
  assert.equal(cleanStationName('Kings Cross St Pancras'), 'Kings Cross St Pancras');
  assert.equal(cleanStationName('Aix-en-Provence TGV'), 'Aix-en-Provence TGV');
  assert.equal(cleanStationName('Zürich HB / 東京駅'), 'Zürich HB 東京駅');
  const leg = withMode('REGIONAL_RAIL');
  leg.start = { ...leg.start, station: 'Baden-Baden (Germany)' };
  leg.end = { ...leg.end, station: 'St. Gallen' };
  const [{ trip }] = convertRailJourney(journey([leg]));
  assert.equal(trip.departure_station, 'Baden-Baden Germany');
  assert.equal(trip.arrival_station, 'St Gallen');
});

test('buses route on roads, trains and city rail on railways, and ferries are not routed', () => {
  assert.equal(legRouteMode(withMode('BUS')), 'road');
  assert.equal(legRouteMode(withMode('COACH')), 'road');
  assert.equal(legRouteMode(withMode('HIGHSPEED_RAIL')), 'train');
  assert.equal(legRouteMode(withMode('SUBWAY')), 'train');
  assert.equal(legRouteMode(train()), 'train');
  assert.equal(legRouteMode(withMode('FERRY')), null);
  assert.equal(legRouteMode(withMode('AIRPLANE')), null);
});

test('route requests use only the departure and arrival stations', () => {
  const leg = train(A, B);
  leg.stops = { stops: [{ station: C.station, geocoordinates: C.geocoordinates }] };
  assert.deepEqual(legRouteRequest(leg), { mode: 'train', start: [52.525, 13.369], end: [53.553, 10.007] });
  assert.equal(legRouteRequest({ ...leg, end: { ...leg.end, geocoordinates: undefined } }), null);
});

test('route files are generated for the requested legs only and a failed route is skipped', async () => {
  const bus = withMode('BUS', {}, 'bus');
  const ferry = withMode('FERRY', {}, 'ferry');
  const kept = withMode('REGIONAL_RAIL', {}, 'kept');
  const failing = withMode('REGIONAL_RAIL', {}, 'failing');
  failing.start = { ...failing.start, ...B };
  failing.end = { ...failing.end, ...C };
  const result = journey([train(), bus, ferry, kept, failing]);
  const calls = [];
  const warn = console.warn; console.warn = () => {};
  try {
    const files = await generateRailRouteFiles(result, [train(), bus, ferry, failing].map(railLegKey), {
      fetchRoute: async (mode, start, end, ...rest) => {
        assert.equal(rest.length, 0);
        calls.push(mode);
        if (calls.length === 3) throw new Error('no route');
        return { coordinates: [[start[1], start[0]], [end[1], end[0]]], distanceKm: 12.34, durationSeconds: 60 };
      },
      uploadFile: async file => {
        assert.match(file.name, /\.geojson$/);
        assert.equal(JSON.parse(await file.text()).features[0].geometry.coordinates[0][0], 13.369);
        return { file_url: `/files/${file.name}`, file_name: file.name, stored_file_name: 'stored' };
      },
    });
    assert.deepEqual(calls, ['train', 'road', 'train']);
    assert.deepEqual(Object.keys(files), [railLegKey(train()), railLegKey(bus)]);
    assert.equal(files[railLegKey(bus)].distance_km, 12.3);
    assert.equal(files[railLegKey(bus)].kml_stored_file_name, 'stored');
  } finally { console.warn = warn; }
});

test('a previous trip route between the same stops is reused before generating a new one', async () => {
  const leg = train(A, B, '10:00', '11:00', 'reuse');
  const unrouted = train(B, C, '11:30', '12:30', 'fresh');
  const previous = { id: 'old', main_category_id: 'main-rail', kml_url: '/files/old.geojson', kml_file_name: 'old.geojson',
    kml_stored_file_name: 'old-stored', distance_km: '280', departure_station: cleanStationName(A.station), arrival_station: 'Somewhere',
    arrival_station_id: B.id, departure_lat: '', departure_lng: '', updated_date: '2026-10-01T00:00:00Z' };
  const trips = [previous, { ...previous, id: 'trashed', kml_url: '/files/trashed.geojson', trashed_at: '2026-10-02', updated_date: '2026-10-03' },
    { ...previous, id: 'shared', kml_url: '/files/shared.geojson', _shared: true, updated_date: '2026-10-03' },
    { ...previous, id: 'bus', kml_url: '/files/bus.geojson', main_category_id: 'main-bus', updated_date: '2026-10-03' }];
  const calls = [];
  const files = await generateRailRouteFiles(journey([leg, unrouted]), [leg, unrouted].map(railLegKey), {
    previousTrips: trips,
    fetchRoute: async (mode, start, end) => { calls.push(mode); return { coordinates: [[start[1], start[0]], [end[1], end[0]]], distanceKm: 5, durationSeconds: 60 }; },
    uploadFile: async file => ({ file_url: `/files/${file.name}`, file_name: file.name }),
  });
  assert.deepEqual(files[railLegKey(leg)], { kml_url: '/files/old.geojson', kml_file_name: 'old.geojson', kml_stored_file_name: 'old-stored', distance_km: 280 });
  assert.deepEqual(calls, ['train']);
  assert.match(files[railLegKey(unrouted)].kml_url, /\.geojson$/);

  const request = legRouteRequest(leg);
  const reversed = { ...previous, id: 'reversed', departure_station: B.station, arrival_station: A.station, arrival_station_id: '' };
  assert.equal(findPreviousRoute(leg, request, [reversed]).id, 'reversed');
  assert.equal(findPreviousRoute(leg, request, [reversed, { ...previous, updated_date: '2020-01-01' }]).id, 'old');
  const far = { ...previous, departure_lat: 40.0, departure_lng: -3.7 };
  assert.equal(findPreviousRoute(leg, request, [far]), null);
});

test('route reuse matches older hyphen-less names, saved names, custom rail types and earlier legs of the same save', async () => {
  const leg = train(A, B, '10:00', '11:00', 'names');
  const request = legRouteRequest(leg);
  const base = { id: 'old', kml_url: '/files/old.geojson', main_category_id: 'main-rail', departure_lat: '', departure_lng: '', arrival_lat: '', arrival_lng: '' };
  const hyphenless = { ...base, departure_station: 'Berlin Germany', arrival_station: 'Hamburg' };
  assert.equal(findPreviousRoute({ ...leg, start: { ...leg.start, station: 'Berlin-(Germany)', id: 'x' }, end: { ...leg.end, id: 'y' } }, request, [hyphenless])?.id, 'old');
  const renamed = { ...base, departure_station: 'Berlin Hbf', arrival_station: 'Hamburg Hbf' };
  const unnamed = { ...leg, start: { ...leg.start, id: 'x' }, end: { ...leg.end, id: 'y' } };
  assert.equal(findPreviousRoute(unnamed, request, [renamed]), null);
  assert.equal(findPreviousRoute(unnamed, request, [renamed], { names: { departure: 'Berlin Hbf', arrival: 'Hamburg Hbf' } })?.id, 'old');
  const settings = { transport_types: [{ id: 'main-custom-tram', name: 'Tram', icon: 'metro', subtypes: [{ id: 'sub-tram', name: 'Tram' }] }] };
  const custom = { ...renamed, main_category_id: 'main-custom-tram', category: 'Tram', category_id: 'sub-tram' };
  const found = findPreviousRoute(unnamed, request, [custom], { names: { departure: 'Berlin Hbf', arrival: 'Hamburg Hbf' }, settings });
  assert.equal(found?.id, 'old');

  const outbound = train(A, B, '10:00', '11:00', 'out');
  const back = train(B, A, '15:00', '16:00', 'back');
  const calls = [];
  const files = await generateRailRouteFiles(journey([outbound, back]), [outbound, back].map(railLegKey), {
    fetchRoute: async (mode, start, end) => { calls.push(mode); return { coordinates: [[start[1], start[0]], [end[1], end[0]]], distanceKm: 5, durationSeconds: 60 }; },
    uploadFile: async file => ({ file_url: `/files/${file.name}`, file_name: file.name }),
  });
  assert.equal(calls.length, 1);
  assert.equal(files[railLegKey(back)].kml_url, files[railLegKey(outbound)].kml_url);
});

test('saving a journey stores route files on new trips without moving their stations', () => {
  const leg = train();
  const input = { ...request(journey([leg])), routeFiles: { [railLegKey(leg)]: { kml_url: '/files/a.geojson', kml_file_name: 'a.geojson', kml_stored_file_name: 's', distance_km: 280.5 } } };
  const { result } = prepareRailSave({}, input, user);
  const [trip] = result.trips;
  assert.equal(trip.kml_url, '/files/a.geojson'); assert.equal(trip.kml_file_name, 'a.geojson');
  assert.equal(trip.distance_km, 280.5);
  assert.equal(trip.departure_lat, 52.525);
  assert.equal(result.journey.entries[0].schedule_key, tripScheduleKey(trip));
  assert.throws(() => prepareRailSave({}, { ...input, routeFiles: [] }, user), /路線檔案/);
  const [plain] = prepareRailSave({}, { ...input, routeFiles: { [railLegKey(leg)]: { kml_url: 7 } } }, user).result.trips;
  assert.equal(plain.kml_url, undefined);
});
