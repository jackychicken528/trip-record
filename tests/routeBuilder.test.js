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

test('buildRoutingUrl uses the BRouter rail API with the sample route and ordered waypoints', () => {
  const url = new URL(buildRoutingUrl(
    'train',
    [51.459409, -0.97229],
    [52.477697, -1.899154],
    [[52.38737, -1.52298]],
  ));
  assert.equal(url.origin + url.pathname, 'https://brouter.de/brouter');
  assert.equal(url.searchParams.get('lonlats'), '-0.97229,51.459409|-1.52298,52.38737|-1.899154,52.477697');
  assert.equal(url.searchParams.get('profile'), 'rail');
  assert.equal(url.searchParams.get('format'), 'geojson');
  assert.equal(url.searchParams.get('alternativeidx'), '0');
});

test('buildRoutingUrl rejects invalid rail endpoints and via points', () => {
  assert.equal(buildRoutingUrl('train', [91, 1], [52, -1]), null);
  assert.equal(buildRoutingUrl('train', [51, -1], [52, -1], [[51.5, 181]]), null);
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
  const result = await fetchGeneratedRoute('road', [22.3, 114.1], [22.4, 114.2], fetchImpl);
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

test('fetchGeneratedRoute uses the BRouter relay and converts elevation and metric strings', async () => {
  const requestedUrls = [];
  const fetchImpl = async url => {
    requestedUrls.push(url);
    return {
      ok: true,
      json: async () => ({
        type: 'FeatureCollection',
        features: [{
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [13.3694, 52.5251] },
        }, {
          type: 'Feature',
          geometry: { type: 'LineString', coordinates: [[13.3694, 52.5251, 35], [9.9937, 53.5511, 10]] },
          properties: { 'track-length': '280000', 'total-time': '12681' },
        }],
      }),
    };
  };

  const result = await fetchGeneratedRoute('train', [52.5251, 13.3694], [53.5511, 9.9937], fetchImpl);

  assert.match(requestedUrls[0], /^\/api\/trip-record\/routing\/rail\/brouter\?/);
  assert.equal(requestedUrls.length, 1);
  assert.equal(result.distanceKm, 280);
  assert.equal(result.durationSeconds, 12681);
  assert.equal(result.provider, 'BRouter');
  assert.deepEqual(result.coordinates, [[13.3694, 52.5251], [9.9937, 53.5511]]);
});

test('fetchGeneratedRoute falls back to BRouter when the app relay is unavailable', async () => {
  const requestedUrls = [];
  const fetchImpl = async url => {
    requestedUrls.push(url);
    if (requestedUrls.length === 1) {
      return { ok: false, status: 404 };
    }
    return {
      ok: true,
      json: async () => ({
        type: 'FeatureCollection',
        features: [{
          type: 'Feature',
          geometry: { type: 'LineString', coordinates: [[2.355967, 48.882554], [6.959238, 50.942583]] },
          properties: { 'track-length': '536572' },
        }],
      }),
    };
  };

  const result = await fetchGeneratedRoute('train', [48.882554, 2.355967], [50.942583, 6.959238], fetchImpl);

  assert.match(requestedUrls[0], /^\/api\/trip-record\/routing\/rail\/brouter\?/);
  assert.match(requestedUrls[1], /^https:\/\/brouter\.de\/brouter\?/);
  assert.equal(requestedUrls[0].split('?')[1], requestedUrls[1].split('?')[1]);
  assert.equal(result.distanceKm, 536.572);
  assert.equal(result.durationSeconds, null);
});

test('fetchGeneratedRoute sends every rail via point in order and exports BRouter metadata', async () => {
  const coordinates = [[-0.97229, 51.459409], [-1.52298, 52.38737], [-1.899154, 52.477697]];
  const fetchImpl = async url => {
    const requestUrl = new URL(url, 'http://localhost');
    assert.equal(requestUrl.searchParams.get('lonlats'), '-0.97229,51.459409|-1.52298,52.38737|-1.899154,52.477697');
    return {
      ok: true,
      json: async () => ({
        type: 'FeatureCollection',
        features: [{
          type: 'Feature',
          geometry: { type: 'LineString', coordinates },
          properties: { 'track-length': '158512', 'total-time': '12681' },
        }],
      }),
    };
  };
  const result = await fetchGeneratedRoute('train', [51.459409, -0.97229], [52.477697, -1.899154], [[52.38737, -1.52298]], fetchImpl);
  const geojson = createRouteGeoJSON({ mode: 'train', ...result });
  assert.deepEqual(geojson.features[0].geometry.coordinates, coordinates);
  assert.equal(geojson.features[0].properties.route_mode, 'train');
  assert.equal(geojson.features[0].properties.route_provider, 'BRouter');
  assert.equal(geojson.features[0].properties.distance_km, 158.5);
  assert.equal(geojson.features[0].properties.duration_seconds, 12681);
});

test('fetchGeneratedRoute measures rail distance when BRouter metrics are missing or invalid', async () => {
  const coordinates = [[114.1, 22.3, 5], [114.2, 22.4, 10]];
  for (const properties of [undefined, {}, { 'track-length': '', 'total-time': null }, { 'track-length': 'invalid', 'total-time': '-1' }]) {
    const result = await fetchGeneratedRoute('train', [22.3, 114.1], [22.4, 114.2], async () => ({
      ok: true,
      json: async () => ({
        type: 'FeatureCollection',
        features: [{ geometry: { type: 'LineString', coordinates }, properties }],
      }),
    }));
    assert.equal(result.distanceKm, calculateRouteDistanceKm(coordinates));
    assert.equal(result.durationSeconds, null);
  }
});

test('fetchGeneratedRoute rejects missing and invalid BRouter route geometry', async () => {
  const payloads = [
    { type: 'FeatureCollection', features: [] },
    { type: 'FeatureCollection', features: [{ geometry: { type: 'Point', coordinates: [0, 0] } }] },
    { type: 'FeatureCollection', features: [{ geometry: { type: 'LineString', coordinates: [[0, 0]] } }] },
    { type: 'FeatureCollection', features: [{ geometry: { type: 'LineString', coordinates: [[0, 0], [181, 91]] } }] },
  ];
  for (const payload of payloads) {
    await assert.rejects(fetchGeneratedRoute('train', [51, -1], [52, -1], async () => ({
      ok: true,
      json: async () => payload,
    })), /找不到連接這兩個地點的路線/);
  }
});

test('fetchGeneratedRoute reports unreachable rail services and HTTP errors', async () => {
  await assert.rejects(fetchGeneratedRoute('train', [51, -1], [52, -1], async () => {
    throw new TypeError('Failed to fetch');
  }), /無法連線至鐵路路線服務/);
  await assert.rejects(fetchGeneratedRoute('train', [51, -1], [52, -1], async () => ({
    ok: false, status: 503,
  })), /路線服務暫時無法使用（503）/);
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
