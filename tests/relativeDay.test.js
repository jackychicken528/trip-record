import test from 'node:test';
import assert from 'node:assert/strict';
import { formatRelativeDay } from '../src/lib/relativeDay.js';

test('relative day display keeps a large numeric value with a Chinese direction label', () => {
  assert.deepEqual(formatRelativeDay(12), { number: 12, label: '天後', spoken: '12 天後' });
  assert.deepEqual(formatRelativeDay(-3), { number: 3, label: '天前', spoken: '3 天前' });
  assert.deepEqual(formatRelativeDay(0), { number: 0, label: '今天', spoken: '今天' });
});

test('relative trip display switches to hours and minutes within a day', async () => {
  const { formatRelativeTrip } = await import('../src/lib/relativeDay.js');
  const trip = { date: '2026-08-14', category: 'Train', departure_time: '10:00', departure_tz_offset: 0, arrival_time: '12:30', arrival_tz_offset: 0 };
  const at = (iso) => Date.parse(iso);
  assert.deepEqual(formatRelativeTrip(trip, at('2026-08-13T12:00Z')), { number: 22, label: '小時後', spoken: '22 小時後' });
  assert.equal(formatRelativeTrip(trip, at('2026-08-14T09:15:30Z')).spoken, '45 分鐘後');
  assert.equal(formatRelativeTrip(trip, at('2026-08-14T10:30Z')).spoken, '2 小時後到達');
  assert.equal(formatRelativeTrip(trip, at('2026-08-14T12:10Z')).spoken, '20 分鐘後到達');
  assert.equal(formatRelativeTrip(trip, at('2026-08-14T15:45Z')).spoken, '3 小時前');
  assert.equal(formatRelativeTrip({ ...trip, departure_time: '', arrival_time: '' }, at('2026-08-14T09:00Z')).label, '天前');
  const live = { ...trip, _railRealtime: { departure: { time: '2026-08-14T10:20:00Z' } } };
  assert.equal(formatRelativeTrip(live, at('2026-08-14T10:05Z')).spoken, '15 分鐘後');
});
