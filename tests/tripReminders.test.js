import test from 'node:test';
import assert from 'node:assert/strict';
import { getDueTripReminder, tripDepartureTimestamp } from '../src/lib/tripReminders.js';

test('departure reminders honor fractional UTC offsets and date boundaries', () => {
  const trip = { date: '2026-10-21', departure_time: '00:15', departure_tz_offset: '5.5' };
  assert.equal(tripDepartureTimestamp(trip), Date.parse('2026-10-20T18:45:00Z'));
  assert.equal(tripDepartureTimestamp({ ...trip, departure_tz_offset: '-8' }), Date.parse('2026-10-21T08:15:00Z'));
  assert.equal(tripDepartureTimestamp({ ...trip, departure_tz_offset: 'invalid' }), null);
  assert.equal(tripDepartureTimestamp({ ...trip, departure_tz_offset: 15 }), null);
});

test('missing offsets use the subscribing device zone and seasonal DST', () => {
  const trip = { date: '2026-07-01', departure_time: '10:30', departure_tz_offset: '' };
  assert.equal(tripDepartureTimestamp(trip, 'Europe/London'), Date.parse('2026-07-01T09:30:00Z'));
  assert.equal(tripDepartureTimestamp({ ...trip, date: '2026-12-01' }, 'Europe/London'), Date.parse('2026-12-01T10:30:00Z'));
  assert.equal(tripDepartureTimestamp(trip, 'Asia/Taipei'), Date.parse('2026-07-01T02:30:00Z'));
  assert.equal(tripDepartureTimestamp(trip, 'invalid/zone'), null);
  assert.equal(tripDepartureTimestamp({ ...trip, date: '2026-03-29', departure_time: '01:30' }, 'Europe/London'), null);
});

test('invalid dates, absent times and malformed clock values never schedule a reminder', () => {
  for (const fields of [
    { date: '2026-02-30', departure_time: '10:00' },
    { date: '2026-10-20', departure_time: '' },
    { date: '2026-10-20', departure_time: '25:00' },
    { date: '2026-10-20', departure_time: '12:60' },
    { date: '', departure_time: '12:00' },
  ]) assert.equal(tripDepartureTimestamp(fields), null);
});

test('only eligible trips within the reminder window are delivered', () => {
  const now = Date.parse('2026-10-20T10:00:00Z');
  const trip = { id: 'trip 1', date: '2026-10-20', departure_time: '10:30', departure_tz_offset: 0, category: '普通', service_name: 'Train', departure_station: 'A', arrival_station: 'B' };
  const device = { reminder_minutes: 30, time_zone: 'Europe/London' };
  const due = getDueTripReminder(trip, device, now);
  assert.match(due.payload.url, /trip=trip%201/);
  assert.match(due.payload.body, /10:30.*A → B/);
  assert.equal(getDueTripReminder(trip, device, now - 1), null);
  assert.ok(getDueTripReminder(trip, device, now + 4 * 60000));
  assert.equal(getDueTripReminder(trip, device, now + 6 * 60000), null);
  assert.equal(getDueTripReminder(trip, device, now + 31 * 60000), null);
  for (const fields of [{ trashed_at: '2026-10-20' }, { _shared: true }, { category: '住宿' }, { category: '觀光' }]) {
    assert.equal(getDueTripReminder({ ...trip, ...fields }, device, now), null);
  }
  assert.equal(getDueTripReminder(trip, { ...device, reminder_minutes: 3 }, now), null);
  assert.notEqual(getDueTripReminder({ ...trip, departure_time: '10:31' }, device, now + 60000).key, due.key);
});
