import test from 'node:test';
import assert from 'node:assert/strict';
import { compactRouteVias, fetchJourneySet, retimeSelfTransfers, selfTransferSections } from '../src/lib/railPlanner/journey-planner.js';
import { adjustRailTrain, executeRailSearch } from '../src/lib/railPlanner/workflow.js';
import { historySearchDate, searchHistoryEntry, withSearchHistoryEntry, withoutSearchHistoryEntry } from '../src/lib/railPlanner/searchHistory.js';
import { A, B, C, DAY, train, journey, searchSnapshot, workflowContext } from '../test-support/railFixtures.js';

const D = { id: 'D', station: 'Altona (Germany)', trainStation: true, geocoordinates: { lat: 53.552, lon: 9.935 } };

function mockFetch(t, handler) {
  const original = globalThis.fetch; const calls = [];
  globalThis.fetch = async (url) => { const parsed = new URL(url); calls.push(parsed); return Response.json(await handler(parsed)); };
  t.after(() => { globalThis.fetch = original; }); return calls;
}
const clock = value => value.slice(11, 16);

test('a self-arranged via resumes the next section from another station after the allowed minutes', async t => {
  const calls = mockFetch(t, url => {
    if (url.searchParams.get('origin') === A.id) return [journey([train(A, B, '10:00', '11:00', 'first')], 'seed')];
    const ready = url.searchParams.get('timestamp');
    return [journey([train(D, C, clock(ready), '14:00', 'second')])];
  });
  const gapVia = { ...B, stopoverMinutes: 40, resumeStation: D };
  const [result] = await fetchJourneySet({ source: 'eurail', origin: A, destination: C, vias: [gapVia], timestamp: `${DAY}T09:00`, arrival: false, minChangeTime: 5, tripsNumber: 1 });
  assert.equal(calls[1].searchParams.get('origin'), 'D');
  assert.equal(clock(calls[1].searchParams.get('timestamp')), '11:45');
  assert.deepEqual(result.legs.map(leg => leg.type), ['TRAIN_TRAVEL', 'SELF_TRANSFER', 'TRAIN_TRAVEL']);
  assert.equal(result.legs[1].start.id, 'B'); assert.equal(result.legs[1].end.id, 'D');
  assert.equal(clock(result.legs[1].end.dateTimeInISO), '11:45');
  assert.deepEqual(selfTransferSections(result), [{ start: 0, end: 1 }, { start: 2, end: 3 }]);
});

test('a self-arranged via with a departure time waits for that local time and arrive-by searches end at the resume station', async t => {
  mockFetch(t, url => {
    if (url.searchParams.get('origin') === A.id) return [journey([train(A, B, '10:00', '11:00', 'first')])];
    return [journey([train(D, C, '15:00', '16:00', 'second')])];
  });
  const [forward] = await fetchJourneySet({ source: 'eurail', origin: A, destination: C, vias: [{ ...B, departureTime: '15:00', resumeStation: D }], timestamp: `${DAY}T09:00`, arrival: false, minChangeTime: 0, tripsNumber: 1 });
  assert.deepEqual(forward.legs[1]._selfTransfer, { departureTime: '15:00' });
  const calls = mockFetch(t, url => (url.searchParams.get('origin') === D.id
    ? [journey([train(D, C, '15:00', '16:00', 'last')])]
    : [journey([train(A, B, '13:00', '14:00', 'feeder')])]));
  const [backward] = await fetchJourneySet({ source: 'eurail', origin: A, destination: C, vias: [{ ...B, stopoverMinutes: 30, resumeStation: D }], timestamp: `${DAY}T17:00`, arrival: true, minChangeTime: 0, tripsNumber: 1 });
  assert.equal(calls[0].searchParams.get('origin'), 'D');
  assert.equal(clock(calls[1].searchParams.get('timestamp')), '14:30');
  assert.deepEqual(backward.legs.map(leg => leg.type), ['TRAIN_TRAVEL', 'SELF_TRANSFER', 'TRAIN_TRAVEL']);
});

test('compacting keeps gap vias that start at the same station and resumes from the resume station', () => {
  assert.equal(compactRouteVias(A, C, [{ ...A, resumeStation: D }]).length, 1);
  assert.equal(compactRouteVias(A, C, [{ ...B, resumeStation: D }, D]).length, 1);
  assert.equal(compactRouteVias(A, C, [{ ...B, resumeStation: B }, B]).length, 1);
});

test('retiming rejects a gap shorter than the allowed minutes', () => {
  const gap = { id: 'gap', type: 'SELF_TRANSFER', start: train(A, B).end, end: train(D, C).start, duration: { hours: 0, minutes: 0 }, _selfTransfer: { minutes: 30 } };
  const fits = journey([train(A, B, '10:00', '11:00', 'a'), gap, train(D, C, '11:40', '13:00', 'b')]);
  assert.equal(clock(retimeSelfTransfers(fits, 5).legs[1].end.dateTimeInISO), '11:40');
  assert.equal(retimeSelfTransfers(fits, 15), null);
});

test('search results keep the gap and train adjustments only rebuild inside their section', async t => {
  mockFetch(t, url => {
    if (url.searchParams.get('origin') === A.id) return [journey([train(A, B, '10:00', '11:00', 'first')])];
    const ready = url.searchParams.get('timestamp');
    return [journey([train(D, C, clock(ready), '15:00', 'second')])];
  });
  const vias = [{ ...B, stopoverMinutes: 30, resumeStation: D }];
  const snapshot = searchSnapshot({ destination: C, vias, requestedVias: vias, seedTripCount: 1 });
  const { state, context } = workflowContext({ lastSearch: snapshot });
  await executeRailSearch(snapshot, undefined, context);
  const [found] = state.Journeys;
  assert.deepEqual(found.legs.map(leg => leg.type), ['TRAIN_TRAVEL', 'SELF_TRANSFER', 'TRAIN_TRAVEL']);

  const calls = mockFetch(t, () => { throw new Error('a single-train section must not search again'); });
  assert.equal(await adjustRailTrain(found, 2, journey([train(D, C, '13:00', '15:30', 'later')]), 'later', undefined, context), true);
  assert.equal(calls.length, 0);
  assert.deepEqual(state.EditingJourney.legs.map(leg => leg.id).filter(id => !id.startsWith('self')), ['first', 'later']);
  assert.equal(clock(state.EditingJourney.legs[1].end.dateTimeInISO), '13:00');

  assert.equal(await adjustRailTrain(found, 0, journey([train(A, B, '11:30', '12:30', 'too-late')]), 'later', undefined, context), false);
  assert.match(state.Error, /自行安排交通/);
});

test('search history keeps the ten newest unique routes with gap and timing details', () => {
  const now = new Date('2026-10-31T12:00:00Z');
  const entry = searchHistoryEntry({ origin: A, destination: C, vias: [{ ...B, stopoverMinutes: 30, resumeStation: D }], date: DAY, time: '09:00', arrivalMode: false }, now);
  assert.deepEqual(entry.vias[0].resumeStation, D); assert.equal(entry.vias[0].stopoverMinutes, 30);
  let history = [];
  for (let index = 0; index < 12; index += 1) history = withSearchHistoryEntry(history, { ...entry, destination: { ...C, id: `C${index}` } });
  assert.equal(history.length, 10); assert.equal(history[0].destination.id, 'C11');
  history = withSearchHistoryEntry(history, { ...entry, destination: { ...C, id: 'C5' }, time: '18:00' });
  assert.equal(history.length, 10); assert.equal(history[0].time, '18:00');
  assert.equal(history.filter(item => item.destination.id === 'C5').length, 1);
  assert.equal(withoutSearchHistoryEntry(history, history[0]).length, 9);
  assert.equal(historySearchDate({ date: '2026-11-05' }, '2026-10-31', '2026-10-31'), '2026-11-05');
  assert.equal(historySearchDate({ date: '2026-10-01' }, '2026-10-31', '2026-11-02'), '2026-11-02');
  assert.equal(historySearchDate({ date: '2026-10-01' }, '2026-10-31', '2026-10-20'), '2026-10-31');
});
