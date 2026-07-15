import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clusterRouteStations,
  DEFAULT_STATION_CLUSTER_DISTANCE_METERS,
} from '../src/lib/stationClustering.js';

test('uses a default station clustering distance of 100 metres', () => {
  assert.equal(DEFAULT_STATION_CLUSTER_DISTANCE_METERS, 100);

  const clusters = clusterRouteStations([
    { tripId: 'first', coords: [[0, 0], [0, 0.0005]] },
  ]);

  assert.equal(clusters.length, 1);
  assert.equal(clusters[0].stations.length, 2);
  assert.ok(Math.abs(clusters[0].position[1] - 0.00025) < 1e-12);
});

test('keeps stations farther than the default 100 metres separate', () => {
  const clusters = clusterRouteStations([
    { tripId: 'first', coords: [[0, 0], [0, 0.001]] },
  ]);

  assert.equal(clusters.length, 2);
  assert.ok(clusters.every(cluster => cluster.stations.length === 1));
});

test('falls back to 100 metres for an invalid configured distance', () => {
  const clusters = clusterRouteStations([
    { tripId: 'first', coords: [[0, 0], [0, 0.0005]] },
  ], null);

  assert.equal(clusters.length, 1);
});

test('uses the configured station clustering distance', () => {
  const clusters = clusterRouteStations([
    { tripId: 'first', coords: [[0, 0], [0, 0.004]] },
  ], 500);

  assert.equal(clusters.length, 1);
  assert.equal(clusters[0].stations.length, 2);
  assert.ok(Math.abs(clusters[0].position[1] - 0.002) < 1e-12);
});

test('does not use station names as a clustering condition', () => {
  const clusters = clusterRouteStations([
    {
      tripId: 'first',
      coords: [[0, 0], [10, 10]],
      departureStation: 'Shared Station',
      arrivalStation: 'First Arrival',
    },
    {
      tripId: 'second',
      coords: [[1, 1], [20, 20]],
      departureStation: 'Shared Station',
      arrivalStation: 'Second Arrival',
    },
  ], 100);

  assert.equal(clusters.length, 4);
});
