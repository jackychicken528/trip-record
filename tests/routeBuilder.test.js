import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildRoutingUrl,
  calculateRouteDistanceKm,
  createRouteGeoJSON,
  fetchGeneratedRoute,
  findViaInsertionIndex,
  resolveTripDistanceKm,
  searchOsmPlaces,
} from '../src/lib/routeBuilder.js';

test('buildRoutingUrl uses OSRM coordinate ordering and the selected profile', () => {
  const url = buildRoutingUrl('road', [48.882554, 2.355967], [50.942583, 6.959238]);
  assert.match(url, /\/driving\/2\.355967,48\.882554;6\.959238,50\.942583\?/);
  assert.match(url, /geometries=geojson/);
});

test('buildRoutingUrl includes ordered via points between the endpoints', () => {
  const url = buildRoutingUrl(
    'road',
    [22.3, 114.1],
    [22.6, 114.4],
    [[22.4, 114.2], [22.5, 114.3]],
  );
  assert.match(url, /\/driving\/114\.1,22\.3;114\.2,22\.4;114\.3,22\.5;114\.4,22\.6\?/);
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

test('fetchGeneratedRoute sends via points to the routing provider', async () => {
  let requestedUrl = '';
  const fetchImpl = async url => {
    requestedUrl = url;
    return {
      ok: true,
      json: async () => ({
        code: 'Ok',
        routes: [{
          geometry: { type: 'LineString', coordinates: [[114.1, 22.3], [114.2, 22.4], [114.4, 22.6]] },
          distance: 1000,
        }],
      }),
    };
  };
  await fetchGeneratedRoute('road', [22.3, 114.1], [22.6, 114.4], [[22.4, 114.2]], fetchImpl);
  assert.match(requestedUrl, /114\.1,22\.3;114\.2,22\.4;114\.4,22\.6/);
});

test('fetchGeneratedRoute uses the app relay for the default Signal rail service', async () => {
  const requestedUrls = [];
  const fetchImpl = async url => {
    requestedUrls.push(url);
    return {
      ok: true,
      json: async () => ({
        code: 'Ok',
        routes: [{
          geometry: { type: 'LineString', coordinates: [[13.3694, 52.5251], [9.9937, 53.5511]] },
          distance: 280000,
        }],
      }),
    };
  };

  const result = await fetchGeneratedRoute('train', [52.5251, 13.3694], [53.5511, 9.9937], fetchImpl);

  assert.match(requestedUrls[0], /^\/api\/trip-record\/routing\/rail\/route\/v1\/train\//);
  assert.equal(requestedUrls.length, 1);
  assert.equal(result.distanceKm, 280);
});

test('fetchGeneratedRoute falls back to Signal when the app relay is unavailable', async () => {
  const requestedUrls = [];
  const fetchImpl = async url => {
    requestedUrls.push(url);
    if (requestedUrls.length === 1) {
      return { ok: false, status: 404 };
    }
    return {
      ok: true,
      json: async () => ({
        code: 'Ok',
        routes: [{
          geometry: { type: 'LineString', coordinates: [[2.355967, 48.882554], [6.959238, 50.942583]] },
          distance: 536572,
        }],
      }),
    };
  };

  const result = await fetchGeneratedRoute('train', [48.882554, 2.355967], [50.942583, 6.959238], fetchImpl);

  assert.match(requestedUrls[0], /^\/api\/trip-record\/routing\/rail\/route\/v1\/train\//);
  assert.match(requestedUrls[1], /^https:\/\/signal\.eu\.org\/osm\/eu\/route\/v1\/train\//);
  assert.equal(result.distanceKm, 536.572);
});

test('findViaInsertionIndex preserves waypoint order when dragging an earlier route segment', () => {
  const route = [[114.0, 22.0], [114.1, 22.1], [114.2, 22.2], [114.3, 22.3], [114.4, 22.4]];
  const vias = [[22.1, 114.1], [22.3, 114.3]];
  assert.equal(findViaInsertionIndex(route, vias, [22.2, 114.2]), 1);
  assert.equal(findViaInsertionIndex(route, vias, [22.35, 114.35]), 2);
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

test('searchOsmPlaces returns selectable OSM labels and numeric coordinates', async () => {
  let requestedUrl = '';
  const fetchImpl = async url => {
    requestedUrl = url;
    return {
      ok: true,
      json: async () => ([
        { place_id: 101, display_name: '淺草寺, 台東區, 東京', lat: '35.714765', lon: '139.796655', type: 'place_of_worship' },
        { place_id: 102, display_name: '無效座標', lat: 'not-a-number', lon: '139.7', type: 'hotel' },
      ]),
    };
  };

  const results = await searchOsmPlaces('淺草寺 東京', fetchImpl);

  const searchUrl = new URL(requestedUrl);
  assert.equal(searchUrl.searchParams.get('q'), '淺草寺 東京');
  assert.equal(searchUrl.searchParams.get('limit'), '5');
  assert.deepEqual(results, [{
    id: '101',
    label: '淺草寺, 台東區, 東京',
    lat: 35.714765,
    lng: 139.796655,
    type: 'place_of_worship',
  }]);
});
