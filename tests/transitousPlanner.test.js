import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchJourneySet, fetchNativeTimetable, londonOptimizationForJourney, checkSeatAvailabilityForLeg, trainName, trainBadgeClass, journeyHasOutOfPassService, isEurostar, trainTypeLabel } from '../src/lib/railPlanner/journey-planner.js';
import { journeyFromTransitousItinerary, stationWallClockToUtc, utcToStationWallClock, transitModesParam, normalizedTransitModeIds, normalizedRoutingOptions,
  transitousStationsFromMatches, splitServiceName, transitousGet, DEFAULT_TRANSIT_MODE_IDS, stationModesOutsideSelection } from '../src/lib/railPlanner/transitous.js';
import { assessPassCoverage } from '../src/lib/railPlanner/passCoverage.js';
import { enrichJourneysWithEurail, matchEurailLeg } from '../src/lib/railPlanner/eurailEnrichment.js';
import { eurailNameQueries } from '../src/lib/railPlanner/eurailStations.js';
import { convertRailJourney } from '../src/lib/railJourney.js';
import { eurailOnlyOption, routeSearchOptions, savedJourneySource, emptySearchMessage } from '../src/lib/railPlanner/workflow.js';
import { A, B, DAY, train, journey } from '../test-support/railFixtures.js';

const FRANKFURT = { name: 'Frankfurt (Main) Hauptbahnhof', stopId: 'de-DELFI_de:06412:10_G', lat: 50.10668, lon: 8.662828, tz: 'Europe/Berlin', vertexType: 'TRANSIT' };
const MUNICH = { name: 'München Hbf', stopId: 'de-DELFI_de:09162:100:11:14', parentId: 'de-DELFI_de:09162:100', lat: 48.14008, lon: 11.557518, tz: 'Europe/Berlin', vertexType: 'TRANSIT', scheduledTrack: '14' };
const MANNHEIM = { name: 'Mannheim Hbf', stopId: 'de-DELFI_de:08222:2417', lat: 49.479, lon: 8.4697, tz: 'Europe/Berlin', vertexType: 'TRANSIT' };
const ST_PANCRAS_INT = { name: 'St-Pancras-International', stopId: 'gb_stp', lat: 51.5317, lon: -0.1263, tz: 'Europe/London', vertexType: 'TRANSIT' };
const KINGS_CROSS_TUBE = { name: "King's Cross St. Pancras", stopId: 'gb_kxtube', lat: 51.5308, lon: -0.1238, tz: 'Europe/London', vertexType: 'TRANSIT' };
const PADDINGTON = { name: 'Paddington', stopId: 'gb_pad', lat: 51.5154, lon: -0.1755, tz: 'Europe/London', vertexType: 'TRANSIT' };
const PARIS_NORD = { name: 'Paris-Nord', stopId: 'fr_nord', lat: 48.8809, lon: 2.3553, tz: 'Europe/Paris', vertexType: 'TRANSIT' };

function at(place, departure, arrival = departure) {
  return { ...place, scheduledDeparture: departure, departure, scheduledArrival: arrival, arrival };
}
function transit(from, to, start, end, extra = {}) {
  return { mode: 'HIGHSPEED_RAIL', from: at(from, start), to: at(to, end), startTime: start, endTime: end,
    scheduledStartTime: start, scheduledEndTime: end, tripId: `trip-${start}`, displayName: 'ICE 593', tripShortName: 'ICE 593',
    agencyName: 'DB Fernverkehr AG', agencyId: '12681', headsign: 'München Hbf', reservation: 'NONE', intermediateStops: [], ...extra };
}
function walk(from, to, start, end, distance = 120) {
  return { mode: 'WALK', from: at(from, start), to: at(to, end), startTime: start, endTime: end, distance };
}
function mockFetch(t, handler) {
  const original = globalThis.fetch; const calls = [];
  globalThis.fetch = async (url, options = {}) => { const parsed = new URL(url); calls.push({ url: parsed, options }); return Response.json(await handler(parsed, options)); };
  t.after(() => { globalThis.fetch = original; }); return calls;
}

test('station wall clocks convert to and from UTC across daylight-saving changes', () => {
  assert.equal(stationWallClockToUtc(`${DAY}T09:00:00.000Z`, 'Europe/Berlin'), '2026-11-02T08:00:00.000Z');
  assert.equal(stationWallClockToUtc('2026-07-01T09:00', 'Europe/London'), '2026-07-01T08:00:00.000Z');
  assert.equal(stationWallClockToUtc('2026-03-29T03:30', 'Europe/Paris'), '2026-03-29T01:30:00.000Z');
  assert.equal(utcToStationWallClock('2026-11-02T23:30:00Z', 'Europe/Berlin'), '2026-11-03T00:30:00.000Z');
  assert.equal(utcToStationWallClock('2026-11-02T23:30:00Z', 'Not/AZone'), '2026-11-02T23:30:00.000Z');
});

test('MOTIS itineraries become station-local planner journeys with transfers, stops and service names', () => {
  const itinerary = { id: 'opaque', legs: [
    { mode: 'WALK', from: { name: 'START', lat: 50.1066, lon: 8.6627, vertexType: 'NORMAL' }, to: at(FRANKFURT, '2026-11-10T08:50:00Z'), startTime: '2026-11-10T08:49:00Z', endTime: '2026-11-10T08:50:00Z' },
    transit(FRANKFURT, MANNHEIM, '2026-11-10T08:50:00Z', '2026-11-10T09:30:00Z', { intermediateStops: [at({ name: 'Darmstadt Hbf', stopId: 'x', lat: 49.87, lon: 8.63 }, '2026-11-10T09:05:00Z', '2026-11-10T09:04:00Z')] }),
    walk(MANNHEIM, { ...MANNHEIM, stopId: 'de-DELFI_de:08222:2417:5:5', parentId: MANNHEIM.stopId }, '2026-11-10T09:30:00Z', '2026-11-10T09:33:00Z'),
    transit({ ...MANNHEIM, stopId: 'de-DELFI_de:08222:2417:5:5' }, MUNICH, '2026-11-10T09:40:00Z', '2026-11-10T12:15:00Z', { displayName: 'TGV INOUI 9577', tripShortName: 'TGV INOUI 9577', agencyName: 'SNCF', mode: 'HIGHSPEED_RAIL' }),
    { mode: 'WALK', from: at(MUNICH, '2026-11-10T12:15:00Z'), to: { name: 'END', lat: 48.1402, lon: 11.5583, vertexType: 'NORMAL' }, startTime: '2026-11-10T12:15:00Z', endTime: '2026-11-10T12:18:00Z' },
  ] };
  const result = journeyFromTransitousItinerary(itinerary);
  assert.deepEqual(result.legs.map(leg => leg.type), ['TRAIN_TRAVEL', 'PLATFORM_CHANGE', 'TRAIN_TRAVEL']);
  assert.equal(result.departure, '2026-11-10T09:50:00.000Z');
  assert.equal(result.arrival, '2026-11-10T13:15:00.000Z');
  assert.deepEqual(result.duration, { hours: 3, minutes: 25 });
  const [ice, , tgv] = result.legs;
  assert.deepEqual({ type: ice.transport.type, number: ice.transport.trainNumber, operator: ice.transport.operatorName }, { type: 'ICE', number: '593', operator: 'DB Fernverkehr AG' });
  assert.equal(ice.start.country, 'Germany'); assert.equal(ice.start.provider, 'transitous'); assert.equal(ice.start.timeZone, 'Europe/Berlin');
  assert.deepEqual(ice.stops.stops[0], { station: 'Darmstadt Hbf', country: 'Germany', stationId: 'x', arrTime: { hours: 10, minutes: 4 }, depTime: { hours: 10, minutes: 5 } });
  assert.equal(ice.legReservationStatus, 'NO_RESERVATION');
  assert.equal(tgv.legReservationStatus, 'REQUIRED');
  assert.equal(tgv.end.platform, '14');
  assert.equal(result.journeyReservationStatus, 'REQUIRED');
  assert.equal(trainName(ice), 'ICE 593 (To München Hbf)');
  assert.equal(trainBadgeClass(ice), 'high-speed');
  assert.deepEqual(splitServiceName('S3'), { type: 'S', number: '3' });
  assert.deepEqual(splitServiceName('Elizabeth line'), { type: 'Elizabeth line', number: '' });
  assert.equal(journeyFromTransitousItinerary({ legs: [walk(FRANKFURT, MUNICH, '2026-11-10T08:00:00Z', '2026-11-10T09:00:00Z')] }), null);
});

test('cross-border journeys keep each station in its own time zone and London tube transfers trigger the hub optimisation', () => {
  const result = journeyFromTransitousItinerary({ legs: [
    transit(PADDINGTON, KINGS_CROSS_TUBE, '2026-11-10T08:39:00Z', '2026-11-10T08:50:00Z', { mode: 'SUBWAY', displayName: 'Hammersmith & City', tripShortName: '', routeShortName: 'Hammersmith & City', agencyName: 'London Underground', headsign: 'Barking' }),
    walk(KINGS_CROSS_TUBE, ST_PANCRAS_INT, '2026-11-10T08:50:00Z', '2026-11-10T08:56:00Z', 310),
    transit(ST_PANCRAS_INT, PARIS_NORD, '2026-11-10T09:31:00Z', '2026-11-10T11:47:00Z', { displayName: 'EST 9014', agencyName: 'Eurostar', headsign: 'Paris-Nord' }),
  ] });
  const [tube, transfer, eurostar] = result.legs;
  assert.equal(transfer.type, 'WALK_STATION_CHANGE'); assert.equal(transfer._walkingOptimized, true); assert.equal(transfer.distanceMeters, 310);
  assert.equal(eurostar.transport.type, 'Eurostar'); assert.equal(eurostar.trainType, 'EST');
  assert.equal(eurostar.start.dateTimeInISO, '2026-11-10T09:31:00.000Z');
  assert.equal(eurostar.end.dateTimeInISO, '2026-11-10T12:47:00.000Z');
  assert.deepEqual(eurostar.duration, { hours: 2, minutes: 16 });
  assert.equal(eurostar.legReservationStatus, 'REQUIRED');
  assert.equal(tube.transport.mode, 'SUBWAY'); assert.equal(trainBadgeClass(tube), 'city-transit');
  assert.equal(trainName(tube), 'Metro Hammersmith & City (To Barking)');
  assert.equal(tube._pass.status, 'separate-ticket'); assert.equal(tube.legReservationStatus, 'NO_RESERVATION');
  assert.equal(journeyHasOutOfPassService(result), false);
  const optimization = londonOptimizationForJourney(result);
  assert.equal(optimization.transferIndex, 0); assert.match(optimization.hub.station, /Farringdon/);
});

test('pass coverage flags private operators, non-Eurail countries and compulsory reservations', () => {
  const leg = (type, operatorName, start = { lat: 41.9, lon: 12.5 }, end = { lat: 45.46, lon: 9.19 }, mode = 'HIGHSPEED_RAIL') => ({
    type: 'TRAIN_TRAVEL', transport: { type, operatorName, mode }, start: { geocoordinates: start }, end: { geocoordinates: end } });
  assert.equal(assessPassCoverage(leg('Italo', 'Italo - Nuovo Trasporto Viaggiatori')).reservation, 'INVALID');
  assert.equal(assessPassCoverage(leg('FR', 'Trenitalia')).reservation, 'REQUIRED');
  assert.equal(assessPassCoverage(leg('IC', 'Trenitalia', undefined, undefined, 'LONG_DISTANCE')).reservation, 'REQUIRED');
  assert.equal(assessPassCoverage(leg('IC', 'DB Fernverkehr', { lat: 52.52, lon: 13.37 }, { lat: 53.55, lon: 10.0 }, 'LONG_DISTANCE')).reservation, 'NO_RESERVATION');
  const ukraine = assessPassCoverage(leg('IC', 'PKP Intercity', { lat: 49.78, lon: 22.77 }, { lat: 50.45, lon: 30.52 }, 'LONG_DISTANCE'));
  assert.deepEqual([ukraine.status, ukraine.country], ['not-covered', 'Ukraine']);
  assert.equal(assessPassCoverage(leg('Sprinter', 'Arriva', { lat: 53.2, lon: 6.56 }, { lat: 53.1, lon: 6.1 }, 'REGIONAL_RAIL')).status, 'not-covered');
  assert.equal(assessPassCoverage(leg('Arriva', 'Arriva Rail North', { lat: 53.48, lon: -2.24 }, { lat: 53.8, lon: -1.55 }, 'REGIONAL_RAIL')).status, 'covered');
  assert.equal(assessPassCoverage(leg('Bus', 'RATP', undefined, undefined, 'BUS')).status, 'separate-ticket');
  // Checked against the Eurail timetable: these take the pass with a reservation.
  const paris = { lat: 48.84, lon: 2.37 }; const lyon = { lat: 45.76, lon: 4.86 };
  assert.deepEqual(Object.values(assessPassCoverage(leg('OUIGO', 'OUIGO', paris, lyon))).slice(0, 1), ['covered']);
  assert.equal(assessPassCoverage(leg('OUIGO', 'OUIGO', paris, lyon)).reservation, 'REQUIRED');
  assert.equal(assessPassCoverage(leg('OUIGO', 'OUIGO ESPAÑA', { lat: 40.4, lon: -3.69 }, { lat: 41.38, lon: 2.14 })).status, 'not-covered');
  assert.equal(assessPassCoverage(leg('WB', 'WESTbahn', { lat: 48.18, lon: 16.37 }, { lat: 47.81, lon: 13.04 }, 'REGIONAL_RAIL')).status, 'covered');
  assert.equal(assessPassCoverage(leg('IC', 'RegioJet a.s.', { lat: 50.08, lon: 14.43 }, { lat: 49.19, lon: 16.61 }, 'LONG_DISTANCE')).reservation, 'REQUIRED');
  assert.equal(assessPassCoverage(leg('Express', 'FlixTrain GmbH', { lat: 52.52, lon: 13.37 }, { lat: 53.55, lon: 10.0 }, 'LONG_DISTANCE')).status, 'not-covered');
  assert.equal(assessPassCoverage(leg('RE', 'DB Regio', { lat: 52.52, lon: 13.37 }, { lat: 52.4, lon: 13.06 }, 'REGIONAL_RAIL'), { motisReservation: 'COMPULSORY' }).reservation, 'REQUIRED');
});

test('mode choices map to MOTIS transit modes and geocoder duplicates merge', () => {
  assert.deepEqual(normalizedTransitModeIds([]), DEFAULT_TRANSIT_MODE_IDS);
  assert.deepEqual(normalizedTransitModeIds(['bus', 'unknown', 'regional']), ['regional', 'bus']);
  assert.equal(transitModesParam(['highspeed', 'cable']), 'HIGHSPEED_RAIL,FUNICULAR,AERIAL_LIFT');
  assert.equal(transitModesParam(undefined), 'HIGHSPEED_RAIL,LONG_DISTANCE,NIGHT_RAIL,REGIONAL_RAIL,SUBURBAN,SUBWAY,TRAM');
  assert.deepEqual([2, 4, 6, 1, 1.5, 'x', undefined].map(factor => normalizedRoutingOptions({ transferTimeFactor: factor }).transferTimeFactor), [2, 4, 6, 4, 4, 4, 4]);
  const stations = transitousStationsFromMatches([
    { type: 'STOP', id: 'gb_pad', name: 'London Paddington', lat: 51.5154, lon: -0.1755, country: 'GB', tz: 'Europe/London', modes: ['LONG_DISTANCE'] },
    { type: 'STOP', id: 'gb_pad2', name: 'London Paddington', lat: 51.5160, lon: -0.1760, country: 'GB', modes: ['SUBWAY'] },
    { type: 'STOP', id: 'gb_bus', name: 'Paddington Station', lat: 51.516, lon: -0.176, country: 'GB', modes: ['BUS'] },
    { type: 'ADDRESS', id: 'street', name: 'Paddington Street', lat: 51.52, lon: -0.15 },
  ]);
  assert.deepEqual(stations.map(station => [station.id, station.station, station.modes, station.trainStation]), [
    ['gb_pad', 'London Paddington (United Kingdom)', ['LONG_DISTANCE', 'SUBWAY'], true],
    ['gb_bus', 'Paddington Station (United Kingdom)', ['BUS'], false],
  ]);
  assert.equal(stations[0].provider, 'transitous'); assert.equal(stations[0].timeZone, 'Europe/London');
  assert.deepEqual(routeSearchOptions({}).source, 'transitous');
  assert.equal(savedJourneySource({}, { legs: [] }), 'eurail');
  assert.equal(savedJourneySource({}, { _source: 'transitous' }), 'transitous');
});

test('same-named stops show their area, the rail station comes first, and a bus-only stop explains an empty search', () => {
  const area = (name, adminLevel, flags = {}) => ({ name, adminLevel, ...flags });
  const [cornwall, brittany] = transitousStationsFromMatches([
    { type: 'STOP', id: 'fr_penzance', name: 'Penzance', lat: 47.8776, lon: -3.9033, country: 'FR', tz: 'Europe/Paris', modes: ['BUS'],
      areas: [area('France', 2), area('Bretagne', 4), area('Concarneau', 8, { default: true, unique: true })] },
    { type: 'STOP', id: 'gb_penzance', name: 'Penzance', lat: 50.1217, lon: -5.5326, country: 'GB', tz: 'Europe/London', modes: ['LONG_DISTANCE', 'BUS'],
      areas: [area('United Kingdom', 2), area('Kernow / Cornwall', 6, { default: true, unique: true }), area('Penzance', 10)] },
  ]);
  assert.deepEqual([cornwall.id, cornwall.area, brittany.id, brittany.area], ['gb_penzance', 'Kernow / Cornwall', 'fr_penzance', 'Concarneau']);
  const [reading] = transitousStationsFromMatches([{ type: 'STOP', id: 'gb_rdg', name: 'Reading', lat: 51.4588, lon: -0.9718, country: 'GB',
    modes: ['LONG_DISTANCE'], areas: [area('United Kingdom', 2), area('Reading', 6, { default: true })] }]);
  assert.equal(reading.area, undefined);

  assert.deepEqual(stationModesOutsideSelection(brittany, undefined), ['BUS']);
  assert.deepEqual(stationModesOutsideSelection(brittany, ['regional', 'bus']), []);
  assert.deepEqual(stationModesOutsideSelection(cornwall, undefined), []);
  assert.deepEqual(stationModesOutsideSelection({ ...brittany, modes: ['RAIL'] }, ['highspeed']), []);
  assert.deepEqual(stationModesOutsideSelection(A, undefined), []);
  assert.equal(emptySearchMessage({ origin: reading, destination: brittany, vias: [] }),
    'Penzance（Concarneau, France）只有巴士服務，不在所選的交通方式內。請確認車站是否正確，或在設定中加入該交通方式。');
  assert.equal(emptySearchMessage({ origin: reading, destination: cornwall, vias: [] }), '找不到符合搜尋條件的路線。');
});

test('Transitous is the default timetable source and receives local times, modes and routing options', async t => {
  const paris = { station: 'Paris-Nord (France)', id: 'fr_nord', provider: 'transitous', timeZone: 'Europe/Paris', geocoordinates: { lat: 48.8809, lon: 2.3553 } };
  const itinerary = (start, end) => ({ legs: [transit(FRANKFURT, MUNICH, start, end)] });
  const calls = mockFetch(t, () => ({ itineraries: [
    itinerary('2026-11-02T07:30:00Z', '2026-11-02T10:00:00Z'),
    itinerary('2026-11-02T08:30:00Z', '2026-11-02T11:00:00Z'),
    itinerary('2026-11-02T09:30:00Z', '2026-11-02T12:00:00Z'),
  ] }));
  const results = await fetchNativeTimetable({ origin: A, destination: paris, vias: [], timestamp: `${DAY}T09:00`, arrival: false,
    minChangeTime: 4, maxChange: 1, tripsNumber: 1, transitModes: ['highspeed', 'bus'],
    routingOptions: { wheelchair: true, noCompulsoryReservation: true, additionalTransferTime: 5, transferTimeFactor: 6 } });
  const params = calls[0].url.searchParams;
  assert.equal(calls[0].url.origin + calls[0].url.pathname, 'https://api.transitous.org/api/v5/plan');
  assert.equal(params.get('fromPlace'), '52.525,13.369');
  assert.equal(params.get('toPlace'), 'fr_nord');
  // A is a coordinate place: the window opens 15 minutes early to cover the
  // walk to the platform, with extra itineraries for the dropped early trains.
  assert.equal(params.get('time'), '2026-11-02T07:45:00.000Z');
  assert.equal(params.get('numItineraries'), '4');
  assert.equal(params.get('arriveBy'), 'false');
  assert.equal(params.get('transitModes'), 'HIGHSPEED_RAIL,BUS');
  assert.deepEqual([params.get('minTransferTime'), params.get('maxTransfers'), params.get('additionalTransferTime'), params.get('transferTimeFactor')], ['4', '1', '5', '6']);
  assert.deepEqual([params.get('pedestrianProfile'), params.get('noCompulsoryReservation'), params.has('requireBikeTransport')], ['WHEELCHAIR', 'true', false]);
  assert.deepEqual(results.map(result => result.departure), ['2026-11-02T09:30:00.000Z']);
  const earlier = await fetchNativeTimetable({ origin: A, destination: paris, vias: [], timestamp: `${DAY}T12:30`, arrival: true, minChangeTime: 0, tripsNumber: 2 });
  // Paris Nord is a Transitous stop, so the arrival time is sent as it is.
  assert.equal(calls[1].url.searchParams.get('time'), '2026-11-02T11:30:00.000Z');
  assert.equal(calls[1].url.searchParams.get('transferTimeFactor'), '4');
  assert.deepEqual(earlier.map(result => result.arrival), ['2026-11-02T11:00:00.000Z', '2026-11-02T12:00:00.000Z']);
});

test('Transitous trains are matched on the Eurail timetable for reservations, fees and seat checks', async t => {
  const frankfurt = { lat: 50.1066, lon: 8.6627 };
  const munich = { lat: 48.1402, lon: 11.5583 };
  const converted = journeyFromTransitousItinerary({ legs: [transit(FRANKFURT, MUNICH, '2026-11-10T08:50:00Z', '2026-11-10T12:15:00Z', { displayName: 'TGV 9577', agencyName: 'SNCF' })] });
  const eurailLeg = { ...train(A, B, '2026-11-10T09:50:00.000Z', '2026-11-10T13:15:00.000Z', 'eurail-9577'), legReservationStatus: 'REQUIRED',
    transport: { type: 'TGV', trainNumber: '9577' }, prices: [{ type: 'SECOND_CLASS', amount: 13 }],
    bookingInformation: { transparency: { checkSeatAvailability: true } }, facilities: ['Wf'] };
  const calls = mockFetch(t, (url, options) => {
    if (url.pathname.endsWith('/locations')) {
      const input = url.searchParams.get('input');
      return input.startsWith('Frankfurt') ? [{ id: '8011068', station: 'Frankfurt(Main)Hbf (Germany)', geocoordinates: frankfurt }]
        : input.startsWith('München') ? [{ id: '8000261', station: 'München Hbf (Germany)', geocoordinates: munich }] : [];
    }
    if (url.pathname.endsWith('/seat-availability')) return { prices: [{ class: '2', amount: 15 }], body: JSON.parse(options.body) };
    return [journey([{ ...eurailLeg, id: 'other', transport: { type: 'ICE', trainNumber: '111' } }], 'wrong'), journey([eurailLeg], 'right')];
  });
  assert.deepEqual(eurailNameQueries('Frankfurt (Main) Hauptbahnhof (Germany)').slice(0, 2), ['Frankfurt (Main) Hauptbahnhof', 'Frankfurt (Main) Hbf']);
  const london = { lat: 51.52, lon: -0.13 };
  assert.equal(eurailNameQueries('St-Pancras-International', london)[0], 'London St Pancras Intl');
  assert.equal(eurailNameQueries('London St Pancras International (United Kingdom)', london)[0], 'London St Pancras Intl');
  assert.equal(eurailNameQueries("King's Cross", london)[0], "London King's Cross");
  assert.equal(eurailNameQueries('Paddington Rail Station', london)[0], 'London Paddington');
  assert.equal(eurailNameQueries('London Euston', london)[0], 'London Euston');
  assert.equal(eurailNameQueries('Victoria', { lat: 53.4875, lon: -2.2425 })[0], 'Victoria');
  assert.equal(eurailNameQueries("King's Cross St. Pancras", london)[0], "King's Cross St. Pancras");
  const shown = journeyFromTransitousItinerary({ legs: [transit(ST_PANCRAS_INT, PARIS_NORD, '2026-11-10T09:31:00Z', '2026-11-10T11:47:00Z', { displayName: 'EST 9014', agencyName: 'Eurostar', headsign: 'Paris-Nord' })] });
  assert.equal(shown.legs[0].start.station, 'London St Pancras Intl');
  assert.equal(trainTypeLabel(shown.legs[0]), 'HSR');
  assert.equal(shown.legs[0].end.station, 'Paris-Nord');
  const BRUSSELS = { name: 'Bruxelles-Midi', stopId: 'be_midi', lat: 50.8358, lon: 4.3361, tz: 'Europe/Brussels', vertexType: 'TRANSIT' };
  for (const displayName of ['ES 475', 'EST 475']) {
    const [sleeper] = journeyFromTransitousItinerary({ legs: [transit(BRUSSELS, MANNHEIM, '2026-11-10T19:22:00Z', '2026-11-11T01:47:00Z', { mode: 'NIGHT_RAIL', displayName, agencyName: 'European Sleeper', headsign: 'Berlin Hbf' })] }).legs;
    assert.equal(isEurostar(sleeper), false);
    assert.equal(sleeper.transport.type, 'European Sleeper');
    assert.equal(trainName(sleeper), 'European Sleeper 475 (To Berlin Hbf)');
    assert.equal(trainTypeLabel(sleeper), 'NT');
    assert.equal(trainBadgeClass({ ...sleeper, transport: { ...sleeper.transport, mode: undefined } }), 'night');
  }
  assert.equal(matchEurailLeg(converted.legs[0], [journey([{ ...eurailLeg, transport: { trainNumber: '111' } }])]), null);
  const [enriched] = await enrichJourneysWithEurail([converted]);
  const leg = enriched.legs[0];
  assert.equal(leg._eurailCheck, 'matched'); assert.equal(leg._pass.source, 'eurail');
  assert.deepEqual(leg.prices, [{ type: 'SECOND_CLASS', amount: 13 }]); assert.deepEqual(leg.facilities, ['Wf']);
  assert.equal(enriched.price, 13);
  const timetable = calls.find(call => call.url.pathname.endsWith('/timetable')).url.searchParams;
  assert.deepEqual([timetable.get('origin'), timetable.get('destination'), timetable.get('maxChange'), timetable.get('arrival'), timetable.get('timestamp')],
    ['8011068', '8000261', '0', 'true', '2026-11-10T13:17:00.000Z']);
  await checkSeatAvailabilityForLeg(leg);
  const posted = JSON.parse(calls.at(-1).options.body);
  assert.equal(posted.leg.id, 'eurail-9577');
  const [again] = await enrichJourneysWithEurail([enriched]);
  assert.equal(again, enriched);
  const missing = journeyFromTransitousItinerary({ legs: [transit(FRANKFURT, MUNICH, '2026-11-10T08:45:00Z', '2026-11-10T12:20:00Z', { mode: 'REGIONAL_RAIL', displayName: 'RE 1234', agencyName: 'Private Rail' })] });
  const [unlisted] = await enrichJourneysWithEurail([missing]);
  assert.equal(unlisted.legs[0]._eurailCheck, 'unlisted');
  assert.equal(unlisted.legs[0].legReservationStatus, 'NO_RESERVATION');
});

test('city transport legs are saved under the built-in bus and metro types', () => {
  const result = journeyFromTransitousItinerary({ legs: [
    transit(PARIS_NORD, { ...PARIS_NORD, name: 'Gare de Lyon', stopId: 'fr_lyon', lat: 48.8443, lon: 2.3743 }, '2026-11-10T12:10:00Z', '2026-11-10T12:30:00Z',
      { mode: 'BUS', displayName: '91', routeShortName: '91', agencyName: 'RATP', headsign: 'Montparnasse' }),
  ] });
  const [entry] = convertRailJourney(result, null);
  assert.deepEqual([entry.trip.category, entry.trip.main_category_id], ['Bus', 'main-bus']);
  assert.equal(entry.trip.departure_tz_offset, 1);
  assert.equal(entry.trip.departure_time, '13:10');
});

test('Transitous requests share two slots and retry answers throttled with 429', async () => {
  let active = 0; let peak = 0; const seen = new Set(); let calls = 0;
  const fetchImpl = async url => {
    calls += 1; active += 1; peak = Math.max(peak, active);
    await new Promise(resolve => setTimeout(resolve, 5));
    active -= 1;
    // Every request is throttled once, like a burst over the Transitous limit.
    if (!seen.has(url)) {
      seen.add(url);
      return new Response('', { status: 429, headers: { 'retry-after': '0' } });
    }
    return Response.json({ itineraries: [] });
  };
  const responses = await Promise.all([1, 2, 3, 4, 5].map(index => transitousGet('plan', { fromPlace: `p${index}` }, { fetchImpl })));
  assert.deepEqual(responses.map(response => response.status), [200, 200, 200, 200, 200]);
  assert.equal(calls, 10);
  assert.equal(peak, 2);
});

test('via searches report each finished segment so the search progress keeps moving', async t => {
  const itinerary = (from, to, start, end) => ({ legs: [transit(from, to, start, end)] });
  mockFetch(t, url => (url.searchParams.get('toPlace') === MANNHEIM.stopId
    ? { itineraries: [itinerary(FRANKFURT, MANNHEIM, '2026-11-02T08:00:00Z', '2026-11-02T08:40:00Z'),
      itinerary(FRANKFURT, MANNHEIM, '2026-11-02T09:00:00Z', '2026-11-02T09:40:00Z')] }
    : { itineraries: [itinerary(MANNHEIM, MUNICH, '2026-11-02T09:00:00Z', '2026-11-02T12:00:00Z'),
      itinerary(MANNHEIM, MUNICH, '2026-11-02T10:00:00Z', '2026-11-02T13:00:00Z')] }));
  const station = (place) => ({ station: place.name, id: place.stopId, provider: 'transitous', timeZone: place.tz, geocoordinates: { lat: place.lat, lon: place.lon } });
  const progress = [];
  const journeys = await fetchJourneySet({ origin: station(FRANKFURT), destination: station(MUNICH), vias: [{ ...station(MANNHEIM), stopoverMinutes: 0 }],
    timestamp: `${DAY}T08:00`, arrival: false, minChangeTime: 0, tripsNumber: 2, onSegment: (done, total) => progress.push([done, total]) });
  assert.equal(journeys.length, 2);
  assert.deepEqual(progress[0], [1, 3]);
  assert.deepEqual(progress.at(-1), [3, 3]);
});

test('London, close-station and pass options apply to Eurail searches only', () => {
  assert.equal(eurailOnlyOption({ source: 'eurail' }, true), true);
  assert.equal(eurailOnlyOption({ source: 'eurail' }, false), false);
  assert.equal(eurailOnlyOption({ source: 'transitous' }, true), false);
  assert.equal(eurailOnlyOption({}, true), false);
});

test('a coordinate origin still returns the first train after the requested time', async t => {
  const reading = { station: 'Reading (United Kingdom)', id: '7031490', geocoordinates: { lat: 51.459209, lon: -0.972321 } };
  const paddington = { station: 'London Paddington (United Kingdom)', id: 'gb_pad', provider: 'transitous', timeZone: 'Europe/London', geocoordinates: { lat: 51.5165, lon: -0.1767 } };
  const READING = { name: 'Reading', stopId: 'gb_rdg', lat: 51.4592, lon: -0.9723, tz: 'Europe/London', vertexType: 'TRANSIT' };
  const PADDINGTON = { name: 'London Paddington', stopId: 'gb_pad', lat: 51.5165, lon: -0.1767, tz: 'Europe/London', vertexType: 'TRANSIT' };
  const origin = { name: 'START', lat: 51.459209, lon: -0.972321, vertexType: 'NORMAL' };
  const itinerary = (start, end) => ({ legs: [
    { mode: 'WALK', from: origin, to: READING, startTime: `2026-11-17T${start}:00Z`, endTime: `2026-11-17T${start}:00Z` },
    transit(READING, PADDINGTON, `2026-11-17T${start}:00Z`, `2026-11-17T${end}:00Z`)] });
  const calls = mockFetch(t, () => ({ itineraries: [itinerary('11:36', '11:59'), itinerary('11:42', '12:06'), itinerary('11:45', '12:09'), itinerary('11:47', '12:11')] }));
  const results = await fetchNativeTimetable({ origin: reading, destination: paddington, vias: [], timestamp: '2026-11-17T11:43', arrival: false, minChangeTime: 0, tripsNumber: 2 });
  assert.equal(calls[0].url.searchParams.get('time'), '2026-11-17T11:28:00.000Z');
  assert.deepEqual(results.map(result => result.departure), ['2026-11-17T11:45:00.000Z', '2026-11-17T11:47:00.000Z']);
});
