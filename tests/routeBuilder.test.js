import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildRoutingUrl,
  calculateRouteDistanceKm,
  createRouteGeoJSON,
  fetchGeneratedRoute,
  resolveTripDistanceKm,
} from '../src/lib/routeBuilder.js';

test('buildRoutingUrl uses OSRM coordinate ordering and the selected profile', () => {
  const url = buildRoutingUrl('road', [48.882554, 2.355967], [50.942583, 6.959238]);
  assert.match(url, /\/driving\/2\.355967,48\.882554;6\.959238,50\.942583\?/);
  assert.match(url, /geometries=geojson/);
});

test('fetchGeneratedRoute returns GeoJSON coordinates and kilometres', async () => {
  const fetchImpl = async () => ({
    ok: true,
    json: async () => ({
      code: 'Ok',
      routes: [{
        geometry: { type: 'LineString', coordinates: [[114.1, 22.3], [114.2, 22.4]] },
        distance: 12345,
        duration: 900,
      }],
    }),
  });
  const result = await fetchGeneratedRoute('train', [22.3, 114.1], [22.4, 114.2], fetchImpl);
  assert.equal(result.distanceKm, 12.345);
  assert.equal(result.durationSeconds, 900);
  assert.deepEqual(result.coordinates[1], [114.2, 22.4]);
});

test('createRouteGeoJSON stores generated route metadata', () => {
  const coordinates = [[114.1, 22.3], [114.2, 22.4]];
  const geojson = createRouteGeoJSON({
    mode: 'custom',
    coordinates,
    startName: '起點',
    endName: '終點',
    generatedAt: '2026-07-15T00:00:00.000Z',
  });
  assert.equal(geojson.features[0].geometry.type, 'LineString');
  assert.equal(geojson.features[0].properties.name, '起點 → 終點');
  assert.equal(geojson.features[0].properties.route_mode, 'custom');
  assert.ok(geojson.features[0].properties.distance_km > 0);
  assert.ok(calculateRouteDistanceKm(coordinates) > 0);
});

test('generated distance uses one decimal only when no distance already exists', () => {
  assert.equal(resolveTripDistanceKm('', 12.345), 12.3);
  assert.equal(resolveTripDistanceKm(null, 12.36), 12.4);
  assert.equal(resolveTripDistanceKm('2477.25', 12.345), '2477.25');
  assert.equal(resolveTripDistanceKm(0, 12.345), 0);
});
