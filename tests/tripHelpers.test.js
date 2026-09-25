import test from 'node:test';
import assert from 'node:assert/strict';

import { formatDurationWithDays, isTripVisibleByListFilters } from '../src/lib/tripHelpers.js';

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
