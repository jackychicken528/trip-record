import test from 'node:test';
import assert from 'node:assert/strict';
import { buildJourneyTimeline } from '../src/lib/railPlanner/journeyTimeline.js';
import { A, B, C, DAY, train, journey } from '../test-support/railFixtures.js';

const at = clock => `${DAY}T${clock}:00.000Z`;
const point = (station, clock, extra = {}) => ({ id: station.id, station: station.station, dateTimeInISO: at(clock), ...extra });
const PANCRAS = { id: 'P', station: 'London St Pancras Intl (United Kingdom)' };
const KINGS_CROSS = { id: 'K', station: 'London Kings Cross (United Kingdom)' };

test('walks between two trains become one joined station with transfer and wait minutes', () => {
  const first = train(A, PANCRAS, '08:00', '10:00', 'one');
  first.end.platform = '5';
  const walk = { type: 'WALK_STATION_CHANGE', start: point(PANCRAS, '10:00'), end: point(KINGS_CROSS, '10:06'), duration: { hours: 0, minutes: 6 } };
  const platform = { type: 'PLATFORM_CHANGE', start: point(KINGS_CROSS, '10:06'), end: point(KINGS_CROSS, '10:08'), duration: { hours: 0, minutes: 2 } };
  const second = train(KINGS_CROSS, B, '10:30', '12:00', 'two');
  second.start.platform = '9';
  const items = buildJourneyTimeline(journey([first, walk, platform, second]));
  assert.deepEqual(items.map(item => item.kind), ['station', 'train', 'station', 'train', 'station']);
  const transfer = items[2];
  assert.equal(transfer.name, 'London St Pancras Intl/London Kings Cross');
  assert.equal(transfer.transferMinutes, 8);
  assert.equal(transfer.waitMinutes, 22);
  assert.equal(transfer.walkingTransfer, true);
  assert.equal(transfer.arrivalPlatform, '5');
  assert.equal(transfer.departurePlatform, '9');
  assert.equal(items[0].isOrigin, true);
  assert.equal(items[0].waitMinutes, null);
  assert.equal(items.at(-1).isDestination, true);
  assert.equal(items[3].legIndex, 3);
});

test('same-station changes, check-in and self-arranged gaps keep their own roles', () => {
  const first = train(A, B, '08:00', '09:00', 'one');
  const checkIn = { type: 'CHKI', start: point(B, '09:20'), end: point(B, '10:00'), duration: { hours: 0, minutes: 40 } };
  const second = train(B, C, '10:00', '12:00', 'two');
  const self = { type: 'SELF_TRANSFER', start: point(C, '12:00'), end: point(A, '13:00'), duration: { hours: 1, minutes: 0 } };
  const third = train(A, B, '13:30', '14:00', 'three');
  const items = buildJourneyTimeline(journey([first, checkIn, second, self, third]));
  assert.deepEqual(items.map(item => item.kind), ['station', 'train', 'station', 'train', 'station', 'self-transfer', 'station', 'train', 'station']);
  assert.equal(items[2].name, 'Hamburg');
  assert.equal(items[2].transferMinutes, 0);
  assert.equal(items[2].waitMinutes, 60);
  assert.equal(items[2].checkIn, checkIn);
  // Waiting is only measured between two timetabled services.
  assert.equal(items[4].waitMinutes, null);
  assert.equal(items[6].waitMinutes, null);
  assert.deepEqual(buildJourneyTimeline({ legs: [] }), []);
});
