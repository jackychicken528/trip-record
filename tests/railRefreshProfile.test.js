import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_RAIL_REFRESH_PROFILE, estimateRailRefreshCount, isDefaultRailRefreshProfile,
  nearestRailRefreshInterval, normalizeRailRefreshProfile,
} from '../src/lib/railRefreshProfile.js';
import { nextRailRefreshAt, ukRailTimestamp } from '../src/lib/ukRailRealtime.js';
import { railPlannedSnapshot, railUpdateChanges, railUpdateNotification, railUpdateSnapshot } from '../src/lib/railUpdateNotifications.js';
import { resolveDefaultMapStyle } from '../src/lib/tripHelpers.js';

const MINUTE = 60_000;
const trip = {
  id: 'trip-1', date: '2026-10-16', service_name: 'VT 9S23', departure_station: 'London Euston',
  arrival_station: 'Milton Keynes Central', departure_time: '12:00', arrival_time: '12:35',
};
const departure = ukRailTimestamp(trip.date, trip.departure_time);
const checked = (at, extra = {}) => ({ status: 'matched', checkedAt: new Date(at).toISOString(), ...extra });

test('refresh profiles fall back to defaults and are clamped, ordered and snapped', () => {
  assert.deepEqual(normalizeRailRefreshProfile(null), {
    departure_breaks: [-120, -10], departure_intervals: [120, 10, 1], arrival_breaks: [-10], arrival_intervals: [10, 1],
  });
  assert.ok(isDefaultRailRefreshProfile(DEFAULT_RAIL_REFRESH_PROFILE));
  assert.equal(nearestRailRefreshInterval(0.2), 1);
  assert.equal(nearestRailRefreshInterval(7), 5);
  assert.equal(nearestRailRefreshInterval(9999), 120);
  assert.equal(nearestRailRefreshInterval('bad'), null);
  const profile = normalizeRailRefreshProfile({
    departure_breaks: [30, -500], departure_intervals: [0, 'x', 45], arrival_breaks: [-999], arrival_intervals: [7, 200],
  });
  assert.deepEqual(profile, {
    departure_breaks: [-5, 0], departure_intervals: [120, 10, 60], arrival_breaks: [-120], arrival_intervals: [5, 120],
  });
  assert.deepEqual(normalizeRailRefreshProfile({ departure_breaks: [-62, -33] }).departure_breaks, [-60, -35]);
  assert.equal(estimateRailRefreshCount(null, 120), 43);
  assert.ok(estimateRailRefreshCount({ departure_intervals: [1, 1, 1], arrival_intervals: [1, 1] }) > 300);
});

test('custom refresh profiles drive the polling schedule before and after departure', () => {
  const profile = { departure_breaks: [-60, -30], departure_intervals: [30, 5, 2], arrival_breaks: [-20], arrival_intervals: [15, 3] };
  assert.equal(nextRailRefreshAt(trip, checked(departure - 240 * MINUTE), departure - 230 * MINUTE, profile), departure - 210 * MINUTE);
  assert.equal(nextRailRefreshAt(trip, checked(departure - 75 * MINUTE), departure - 70 * MINUTE, profile), departure - 60 * MINUTE);
  assert.equal(nextRailRefreshAt(trip, checked(departure - 50 * MINUTE), departure - 50 * MINUTE, profile), departure - 45 * MINUTE);
  assert.equal(nextRailRefreshAt(trip, checked(departure - 20 * MINUTE), departure - 20 * MINUTE, profile), departure - 18 * MINUTE);
  // A long final pre-departure interval never skips past the departure.
  const sparse = { ...profile, departure_intervals: [30, 5, 60] };
  assert.equal(nextRailRefreshAt(trip, checked(departure - 5 * MINUTE), departure - 5 * MINUTE, sparse), departure);
  // After departure, segments follow the expected arrival (12:35).
  assert.equal(nextRailRefreshAt(trip, checked(departure), departure, profile), departure + 15 * MINUTE);
  assert.equal(nextRailRefreshAt(trip, checked(departure + 10 * MINUTE), departure + 10 * MINUTE, profile), departure + 15 * MINUTE);
  assert.equal(nextRailRefreshAt(trip, checked(departure + 20 * MINUTE), departure + 20 * MINUTE, profile), departure + 23 * MINUTE);
});

test('train update notifications report first live data, changes and cancellations only', () => {
  const result = {
    status: 'matched', operator: 'Avanti West Coast', trainId: '1A23',
    departure: { scheduled: '2026-10-16T11:00:00.000Z', time: '2026-10-16T11:05:00.000Z', actual: false, delayMinutes: 5, platform: '4', platformConfirmed: false },
    arrival: { scheduled: '2026-10-16T11:35:00.000Z', time: '2026-10-16T11:35:00.000Z', actual: false, delayMinutes: 0, platform: null },
  };
  assert.equal(railUpdateSnapshot({ status: 'not_found' }), null);
  const first = railUpdateChanges(railPlannedSnapshot(result), railUpdateSnapshot(result));
  assert.deepEqual(first.map(change => `${change.activity}.${change.field}`), ['departure.time', 'departure.platform']);
  assert.deepEqual(railUpdateChanges(railUpdateSnapshot(result), railUpdateSnapshot(result)), []);
  const payload = railUpdateNotification(trip, result, first, 'zh-Hant');
  assert.equal(payload.title, 'VT 9S23・時間更新、月台更新');
  assert.equal(payload.body, '出發 London Euston：原定 12:00・預計 12:05（延誤 5 分）・月台 4（暫定）\n到達 Milton Keynes Central：原定 12:35・預計 12:35（準時）・月台待定');
  assert.equal(payload.tag, 'rail-trip-1');
  assert.equal(payload.url, '/?trip=trip-1');

  const moved = { ...result, departure: { ...result.departure, platform: '5', platformConfirmed: true } };
  const platformChange = railUpdateChanges(railUpdateSnapshot(result), railUpdateSnapshot(moved));
  assert.deepEqual(platformChange, [{ activity: 'departure', field: 'platform', before: '4', after: '5' }]);
  const english = railUpdateNotification(trip, moved, platformChange, 'en');
  assert.equal(english.title, 'VT 9S23 · Platform update');
  assert.match(english.body, /^Departure London Euston: planned 12:00 · expected 12:05 \(5 min late\) · Platform 5 \(was 4\)\nArrival /);

  const cancelled = { ...moved, departure: { ...moved.departure, cancelled: true } };
  const cancellation = railUpdateChanges(railUpdateSnapshot(moved), railUpdateSnapshot(cancelled));
  assert.match(railUpdateNotification(trip, cancelled, cancellation, 'zh-Hant').title, /列車已取消$/);
});

test('saved default map style overrides the theme-matched style', () => {
  assert.equal(resolveDefaultMapStyle('satellite', 'light'), 'satellite');
  assert.equal(resolveDefaultMapStyle('auto', 'light'), 'plain');
  assert.equal(resolveDefaultMapStyle(undefined, 'dark'), 'dark');
  assert.equal(resolveDefaultMapStyle('toString', 'dark'), 'dark');
});
