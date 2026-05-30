import test from 'node:test';
import assert from 'node:assert/strict';

import {
  DASHBOARD_TIME_METRICS,
  getDashboardTimeMetric,
} from '../src/lib/dashboardTimeMetrics.js';

test('dashboard time metrics expose one chart series at a time', () => {
  assert.deepEqual(DASHBOARD_TIME_METRICS.map(metric => metric.key), ['count', 'km', 'hours']);
  assert.equal(getDashboardTimeMetric('count').dataKey, 'count');
  assert.equal(getDashboardTimeMetric('km').dataKey, 'km');
  assert.equal(getDashboardTimeMetric('hours').dataKey, 'hours');
});

test('getDashboardTimeMetric falls back to trip count for unknown keys', () => {
  assert.equal(getDashboardTimeMetric('missing').key, 'count');
  assert.equal(getDashboardTimeMetric('').label, '行程數');
});
