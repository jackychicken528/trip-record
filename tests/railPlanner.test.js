import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchNativeTimetable, fetchJourneySet, nextJourneySearchBoundary, deduplicateIdenticalJourneys,
  londonOptimizationForJourney, withConfiguredEurostarCheckIn, adjacentPublicTransport, isCrossChannelEurostar,
  alternativeReadyDeadline, eurostarBufferIssue, prepareEurostarJourneySet,
  retimePublicTransportBlock, checkSeatAvailabilityForLeg } from '../src/lib/railPlanner/journey-planner.js';
import { executeRailSearch, loadRailAlternatives, adjustRailTrain } from '../src/lib/railPlanner/workflow.js';
import { A, B, C, DAY, train, journey, searchSnapshot, workflowContext } from '../test-support/railFixtures.js';

function mockFetch(t, handler) {
  const original = globalThis.fetch; const calls = [];
  globalThis.fetch = async (url, options = {}) => { const parsed = new URL(url); calls.push({ url: parsed, options }); return Response.json(await handler(parsed, options)); };
  t.after(() => { globalThis.fetch = original; }); return calls;
}
function query(extra = {}) { return { source: 'eurail', origin: A, destination: B, vias: [], timestamp: `${DAY}T09:00`, arrival: false, minChangeTime: 3, ...extra }; }

test('native timetable contract keeps station-local timestamps and explicit currency, stops, changes and cancellation', async t => {
  const result = journey(); const calls = mockFetch(t, () => [result]); const controller = new AbortController();
  assert.equal((await fetchNativeTimetable(query({ maxChange: 0, tripsNumber: 5, signal: controller.signal })))[0].id, result.id);
  const { url, options } = calls[0];
  assert.equal(url.searchParams.get('timestamp'), `${DAY}T09:00:00.000Z`);
  assert.equal(url.searchParams.get('maxChange'), '0'); assert.equal(url.searchParams.get('tripsNumber'), '5');
  assert.equal(url.searchParams.get('currency'), 'EUR'); assert.equal(url.searchParams.get('includeStops'), 'true');
  assert.equal(options.signal, controller.signal); assert.equal(url.searchParams.has('via'), false);
});

test('ordered via searches chain every seed with one-result followups and apply stopovers on every segment', async t => {
  const calls = mockFetch(t, url => {
    if (url.searchParams.get('origin') === A.id) return [journey([train(A, B)], 'seed1'), journey([train(A, B, '10:30', '11:30', 'seed2')], 'seed2')];
    const ready = url.searchParams.get('timestamp');
    return [journey([train(B, C, ready.slice(11,16), '13:00', `next-${ready}`)])];
  });
  const results = await fetchJourneySet(query({ destination: C, vias: [{ ...B, stopoverMinutes: 20 }], tripsNumber: 5 }));
  assert.equal(results.length, 2); assert.equal(results[0].legs.filter(leg => leg.type === 'TRAIN_TRAVEL').length, 2);
  assert.equal(calls[0].url.searchParams.get('tripsNumber'), '5');
  assert.deepEqual(calls.slice(1).map(call => call.url.searchParams.get('tripsNumber')), ['1', '1']);
  assert.deepEqual(calls.slice(1).map(call => call.url.searchParams.get('timestamp').slice(11,16)), ['11:23', '11:53']);
});

test('search workflow fills unique results, pagination steps outside immutable edges, and late cancelled responses stay hidden', async t => {
  const options = Array.from({ length: 5 }, (_, index) => journey([train(A, B, `${10+index}:00`, `${11+index}:00`, `service${index}`)], `result${index}`));
  const calls = mockFetch(t, () => options);
  const { state, context } = workflowContext();
  await executeRailSearch(searchSnapshot(), undefined, context);
  assert.equal(state.Journeys.length, 5); assert.equal(state.Error, '');
  assert.equal(calls[0].url.searchParams.get('tripsNumber'), '5');
  assert.equal(nextJourneySearchBoundary(state.Journeys, false).slice(11,16), '14:01');
  assert.equal(nextJourneySearchBoundary(state.Journeys, true).slice(11,16), '10:59');
  assert.equal(deduplicateIdenticalJourneys([options[0], { ...options[0], id: 'opaque' }]).unique.length, 1);
  let release;
  globalThis.fetch = async () => { await new Promise(resolve => { release = resolve; }); return Response.json(options); };
  const pending = executeRailSearch(searchSnapshot(), undefined, context);
  context.abortRef.current.abort(); state.Journeys = ['newer results']; release(); await pending;
  assert.deepEqual(state.Journeys, ['newer results']);
});

test('train picker requests five direct earlier and later alternatives with strict boundaries', async t => {
  const current = journey([train(A, B, '12:00', '13:00', 'current')]);
  const calls = mockFetch(t, url => {
    const earlier = url.searchParams.get('arrival') === 'true';
    return Array.from({ length: 5 }, (_, index) => {
      const hour = earlier ? 6 + index : 13 + index;
      return journey([train(A, B, `${String(hour).padStart(2,'0')}:00`, `${String(hour+1).padStart(2,'0')}:00`, `${earlier?'early':'late'}${index}`)]);
    });
  });
  const { state, context } = workflowContext();
  await loadRailAlternatives(current, 0, context);
  assert.equal(state.TrainPicker.earlier.length, 5); assert.equal(state.TrainPicker.later.length, 5);
  assert.equal(calls.length, 2);
  assert.deepEqual(calls.map(call => call.url.searchParams.get('timestamp').slice(11,16)), ['12:59','12:01']);
  assert.ok(calls.every(call => call.url.searchParams.get('maxChange') === '0' && call.url.searchParams.get('tripsNumber') === '5'));
});

test('earlier replacements rebuild the approach while later replacements rebuild the suffix without editing the original', async t => {
  const original = journey([train(A, B, '10:00', '11:00', 'first'), train(B, C, '11:10', '12:10', 'second')]);
  const before = structuredClone(original);
  const calls = mockFetch(t, url => url.searchParams.get('arrival') === 'true'
    ? [journey([train(A,B,'08:00','09:00','earlier-feeder')])]
    : [journey([train(B,C,'14:00','15:00','later-connection')])]);
  const { state, context } = workflowContext({ lastSearch: searchSnapshot({ destination: C }) });
  assert.equal(await adjustRailTrain(original, 1, journey([train(B,C,'09:10','10:10','earlier')]), 'earlier', context), true);
  assert.equal(state.EditingJourney.legs.filter(leg => leg.type === 'TRAIN_TRAVEL')[0].id, 'earlier-feeder');
  assert.equal(calls[0].url.searchParams.get('arrival'), 'true');
  assert.equal(await adjustRailTrain(original, 0, journey([train(A,B,'12:00','13:00','later')]), 'later', context), true);
  assert.equal(state.EditingJourney.legs.filter(leg => leg.type === 'TRAIN_TRAVEL').at(-1).id, 'later-connection');
  assert.deepEqual(original, before);
});

test('replacements keep neighbouring trains without searching unless their times clash', async t => {
  const original = journey([train(A, B, '10:00', '11:00', 'first'), train(B, C, '12:00', '13:00', 'second')]);
  const calls = mockFetch(t, () => { throw new Error('non-clashing neighbours must not be searched again'); });
  const { state, context } = workflowContext({ lastSearch: searchSnapshot({ destination: C, minChangeTime: 15 }) });
  assert.equal(await adjustRailTrain(original, 1, journey([train(B, C, '11:05', '12:05', 'earlier')]), 'earlier', context), true);
  assert.deepEqual(state.EditingJourney.legs.filter(leg => leg.type === 'TRAIN_TRAVEL').map(leg => leg.id), ['first', 'earlier']);
  assert.equal(await adjustRailTrain(original, 0, journey([train(A, B, '10:55', '11:58', 'later')]), 'later', context), true);
  assert.deepEqual(state.EditingJourney.legs.filter(leg => leg.type === 'TRAIN_TRAVEL').map(leg => leg.id), ['later', 'second']);
  assert.equal(calls.length, 0);
});

test('infeasible replacements and upstream failures retain the original journey', async t => {
  mockFetch(t, () => []);
  const original = journey([train(), train(B,C,'11:10','12:10','second')]);
  const { state, context } = workflowContext({ lastSearch: searchSnapshot({ destination: C }) });
  assert.equal(await adjustRailTrain(original, 0, journey([train(A,B,'12:00','13:00','later')]), 'later', context), false);
  assert.equal(state.EditingJourney, original); assert.match(state.Error, /找不到可行/);
});

test('London hub selection, public transfer retiming and Eurostar check-in keep their source semantics', () => {
  const pancras = { ...B, station: 'London St Pancras (United Kingdom)' };
  const transfer = { ...train(A,pancras,'10:00','10:30','transfer'), type: 'PUBLIC_TRANSPORT' };
  assert.equal(londonOptimizationForJourney(journey([transfer])).hub.id, '7005770');
  const original = journey([train(), transfer, train(pancras,C,'11:30','14:00','eurostar')]);
  original.legs[2].transport.operatorName = 'Eurostar';
  original.legs[2].start.country = 'United Kingdom';
  const configured = withConfiguredEurostarCheckIn(original,60,true);
  assert.equal(configured.legs.find(leg=>leg.type==='CHKI').start.dateTimeInISO.slice(11,16),'10:30');
  assert.equal(adjacentPublicTransport(original,2,'before').legs[0].id,'transfer');
  const retimed = retimePublicTransportBlock([transfer],`${DAY}T13:00:00Z`,'after');
  assert.equal(retimed[0].start.dateTimeInISO.slice(11,16),'13:00');
  assert.equal(retimed[0]._transferRetimed,true); assert.equal(transfer.start.dateTimeInISO.slice(11,16),'10:00');
});

test('Eurostar check-in applies only to cross-Channel trains', () => {
  const eurostar = (origin, destination, originCountry, destinationCountry) => {
    const leg = train(origin, destination, '11:30', '14:00', 'eurostar');
    leg.transport.operatorName = 'Eurostar';
    leg.start.country = originCountry; leg.end.country = destinationCountry;
    return leg;
  };
  const paris = { id: 'P', station: 'Paris Nord (France)', geocoordinates: { lat: 48.880, lon: 2.355 } };
  const brussels = { id: 'BR', station: 'Bruxelles Midi (Belgium)', geocoordinates: { lat: 50.836, lon: 4.336 } };
  const london = { id: 'L', station: 'London St Pancras (United Kingdom)', geocoordinates: { lat: 51.531, lon: -0.126 } };
  const feeder = train(A, paris, '10:00', '11:20', 'feeder');

  const continental = journey([feeder, eurostar(paris, brussels, 'France', 'Belgium')]);
  assert.equal(isCrossChannelEurostar(continental.legs[1]), false);
  assert.equal(withConfiguredEurostarCheckIn(continental, 60, true), continental);
  assert.equal(eurostarBufferIssue(continental, 60, true), 0);
  assert.equal(alternativeReadyDeadline(journey([continental.legs[1]]), 3, 60).slice(11, 16), '11:27');

  const outbound = journey([feeder, eurostar(london, paris, 'United Kingdom', 'France')]);
  const inbound = journey([feeder, eurostar(paris, london, 'France', 'United Kingdom')]);
  assert.equal(isCrossChannelEurostar(outbound.legs[1]), true);
  assert.equal(isCrossChannelEurostar(inbound.legs[1]), true);
  assert.equal(withConfiguredEurostarCheckIn(inbound, 60, true).legs.some(leg => leg.type === 'CHKI'), true);
  assert.equal(eurostarBufferIssue(inbound, 60, true), 50);
  // Without a country label, the station coordinates decide.
  const bare = station => ({ ...station, station: station.station.replace(/ \(.*\)$/, '') });
  assert.equal(isCrossChannelEurostar(eurostar(bare(paris), bare(london), '', '')), true);
  assert.equal(isCrossChannelEurostar(eurostar(bare(paris), bare(brussels), '', '')), false);
});

test('a seed boarding its Eurostar at the origin keeps it when the feed names the station differently', async t => {
  // Transitous: origin "Brussel-Zuid" (SNCB), Eurostar's own feed boards at "Bruxelles-Midi".
  const origin = { id: 'be-sncb_S8814001', station: 'Brussel-Zuid (Belgium)', provider: 'transitous', geocoordinates: { lat: 50.8357, lon: 4.3365 } };
  const midi = { id: 'fr-eurostar_bruxelles_midi_1', station: 'Bruxelles-Midi (Belgium)', geocoordinates: { lat: 50.8354, lon: 4.3357 } };
  const london = { id: 'L', station: 'St Pancras International (United Kingdom)', geocoordinates: { lat: 51.531, lon: -0.126 } };
  const eurostar = train(midi, london, '20:56', '21:57', 'est-9165');
  eurostar.transport.operatorName = 'Eurostar';
  eurostar.start.country = 'Belgium'; eurostar.end.country = 'United Kingdom';
  const calls = mockFetch(t, () => { throw new Error('no feeder search expected'); });
  const prepared = await prepareEurostarJourneySet({
    query: { source: 'transitous', origin, destination: london, vias: [], timestamp: `${DAY}T15:30`, arrival: false, minChangeTime: 3 },
    initialJourneys: [journey([eurostar], 'late-eurostar')], activeVias: [], eurostarMinutes: 60, closeStations: true,
    includeJourney: () => true, includeConnection: () => true, targetCount: 1, maxAdditionalPages: 0,
  });
  assert.equal(calls.length, 0);
  assert.equal(prepared.length, 1);
  assert.deepEqual(prepared[0].legs.map(leg => leg.type), ['CHKI', 'TRAIN_TRAVEL']);
  assert.equal(prepared[0].departure.slice(11, 16), '19:56');
});

test('unavailable seat offers mean sold out', async t => {
  const leg=train();
  mockFetch(t,()=>({prices:[]}));
  const checked=await checkSeatAvailabilityForLeg({...leg,bookingInformation:{transparency:{checkSeatAvailability:true}}});
  assert.equal(checked.reservationAvailability.status,'SOLD_OUT');
});
