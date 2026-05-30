import test from 'node:test';
import assert from 'node:assert/strict';

import { formatDurationWithDays } from '../src/lib/tripHelpers.js';

test('formatDurationWithDays renders long durations as day:hour:minute', () => {
  assert.equal(formatDurationWithDays(623 * 60 + 28), '25:23:28');
  assert.equal(formatDurationWithDays(229 * 60 + 27), '9:13:27');
  assert.equal(formatDurationWithDays(12 * 60 + 5), '0:12:05');
});

test('formatDurationWithDays returns null for empty durations', () => {
  assert.equal(formatDurationWithDays(0), null);
  assert.equal(formatDurationWithDays(null), null);
});
