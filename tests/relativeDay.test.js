import test from 'node:test';
import assert from 'node:assert/strict';
import { formatRelativeDay } from '../src/lib/relativeDay.js';

test('relative day display keeps a large numeric value with a Chinese direction label', () => {
  assert.deepEqual(formatRelativeDay(12), { number: 12, label: '天後', spoken: '12 天後' });
  assert.deepEqual(formatRelativeDay(-3), { number: 3, label: '天前', spoken: '3 天前' });
  assert.deepEqual(formatRelativeDay(0), { number: 0, label: '今天', spoken: '今天' });
});
