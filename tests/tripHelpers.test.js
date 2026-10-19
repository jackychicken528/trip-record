import test from 'node:test';
import assert from 'node:assert/strict';

import { formatDurationWithDays, isFutureTrip, isTripVisibleByListFilters } from '../src/lib/tripHelpers.js';

test('transport trips move to past one hour after arrival', () => {
  const trip = { date: '2026-10-04', arrival_time: '08:52', arrival_tz_offset: 1 };
  const arrival = Date.parse('2026-10-04T07:52:00Z');
  const cutoff = arrival + 60 * 60 * 1000;
  assert.equal(isFutureTrip(trip, arrival), true);
  assert.equal(isFutureTrip(trip, cutoff - 1), true);
  assert.equal(isFutureTrip(trip, cutoff), false);
  assert.equal(isFutureTrip(trip, Date.parse('2026-10-04T09:00:00Z')), false);
});

test('overnight trips remain future until arrival on the next day', () => {
  const trip = {
    date: '2026-12-31', departure_time: '23:00', arrival_time: '01:15',
    arrival_day_offset: 1, arrival_tz_offset: 0,
  };
  assert.equal(isFutureTrip(trip, Date.parse('2027-01-01T02:14:59.999Z')), true);
  assert.equal(isFutureTrip(trip, Date.parse('2027-01-01T02:15:00Z')), false);
});

test('arrival uses its own UTC offset including zero, negative, and fractional offsets', () => {
  const trip = { date: '2026-10-04', arrival_time: '14:00', departure_tz_offset: 9 };
  const now = Date.parse('2026-10-04T13:30:00Z');
  assert.equal(isFutureTrip({ ...trip, arrival_tz_offset: 1 }, now), true);
  assert.equal(isFutureTrip({ ...trip, arrival_tz_offset: 0 }, now), true);
  assert.equal(isFutureTrip({ ...trip, arrival_tz_offset: -4 }, now), true);
  assert.equal(isFutureTrip({ ...trip, arrival_tz_offset: 5.5 }, Date.parse('2026-10-04T09:30:00.001Z')), false);
});

test('missing arrival UTC offsets use the browser-local wall clock', () => {
  const trip = { date: '2026-10-04', arrival_time: '14:00' };
  const localArrival = new Date(2026, 9, 4, 14, 0).getTime();
  for (const offset of [undefined, null, '']) {
    assert.equal(isFutureTrip({ ...trip, arrival_tz_offset: offset }, localArrival - 1), true);
    assert.equal(isFutureTrip({ ...trip, arrival_tz_offset: offset }, localArrival + 60 * 60 * 1000 - 1), true);
    assert.equal(isFutureTrip({ ...trip, arrival_tz_offset: offset }, localArrival + 60 * 60 * 1000), false);
  }
});

test('date-only transport records move to past one hour after day end', () => {
  const trip = { date: '2026-10-04', arrival_tz_offset: 0 };
  assert.equal(isFutureTrip(trip, Date.parse('2026-10-04T23:59:59.999Z')), true);
  assert.equal(isFutureTrip(trip, Date.parse('2026-10-05T00:59:59.999Z')), true);
  assert.equal(isFutureTrip(trip, Date.parse('2026-10-05T01:00:00Z')), false);
  assert.equal(isFutureTrip({ ...trip, arrival_day_offset: 1 }, Date.parse('2026-10-05T12:00:00Z')), true);
  assert.equal(isFutureTrip({ date: '2026-10-04' }, new Date(2026, 9, 4, 23, 59, 59, 999).getTime()), true);
});

test('actual arrival time overrides the scheduled time for transport trip cutoff', () => {
  const trip = {
    date: '2026-10-04', arrival_time: '12:00', arrival_tz_offset: 0,
    _railRealtime: { arrival: { actual: true, time: '2026-10-04T15:30:00.000Z' } },
  };
  const cutoff = Date.parse('2026-10-04T16:30:00.000Z');
  assert.equal(isFutureTrip(trip, cutoff - 1), true);
  assert.equal(isFutureTrip(trip, cutoff), false);
  assert.equal(isFutureTrip({ ...trip, _railRealtime: { arrival: { actual: false, time: '2026-10-04T15:30:00.000Z' } } }, Date.parse('2026-10-04T13:00:00.001Z')), false);
});

test('hotels and tourist attractions move to past after their local calendar day ends', () => {
  const endOfDay = new Date(2026, 9, 4, 23, 59, 59, 999).getTime();
  for (const category of ['住宿', '觀光']) {
    const trip = { date: '2026-10-04', category, arrival_time: '08:00', arrival_tz_offset: -8 };
    assert.equal(isFutureTrip(trip, endOfDay), true);
    assert.equal(isFutureTrip(trip, endOfDay + 1), false);
  }
});

test('formatDurationWithDays renders long durations as day:hour:minute', () => {
  assert.equal(formatDurationWithDays(623 * 60 + 28), '25:23:28');
  assert.equal(formatDurationWithDays(229 * 60 + 27), '9:13:27');
  assert.equal(formatDurationWithDays(12 * 60 + 5), '0:12:05');
});

test('formatDurationWithDays returns null for empty durations', () => {
  assert.equal(formatDurationWithDays(0), null);
  assert.equal(formatDurationWithDays(null), null);
});

test('list filters combine transport visibility with inclusive date bounds', () => {
  const trip = { date: '2026-08-12', category: '住宿' };

  assert.equal(isTripVisibleByListFilters(trip, {
    hiddenCategories: new Set(),
    dateFrom: '2026-08-12',
    dateTo: '2026-08-12',
  }), true);
  assert.equal(isTripVisibleByListFilters(trip, {
    hiddenCategories: new Set(['住宿']),
    dateFrom: '',
    dateTo: '',
  }), false);
  assert.equal(isTripVisibleByListFilters(trip, {
    hiddenCategories: new Set(),
    dateFrom: '2026-08-13',
    dateTo: '',
  }), false);
});
