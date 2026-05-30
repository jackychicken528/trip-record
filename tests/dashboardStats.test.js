import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildDashboardStats,
  getContinent,
  getPlaceType,
} from '../src/lib/dashboardStats.js';

const trips = [
  {
    id: 'flight-1',
    date: '2025-01-03',
    category: '航空',
    service_name: 'CX500',
    departure_station: 'HKG',
    departure_country: 'HK',
    arrival_station: 'NRT',
    arrival_country: 'JP',
    distance_km: 2960,
    duration_minutes: 250,
  },
  {
    id: 'flight-2',
    date: '2025-01-09',
    category: '航空',
    service_name: 'JL51',
    departure_station: 'HND',
    departure_country: 'JP',
    arrival_station: 'SYD',
    arrival_country: 'AU',
    distance_km: 7800,
    duration_minutes: 570,
  },
  {
    id: 'rail-1',
    date: '2025-01-05',
    category: '新幹線',
    service_name: 'Nozomi',
    departure_station: '東京',
    departure_country: 'JP',
    arrival_station: '京都',
    arrival_country: 'JP',
    distance_km: 513,
    duration_minutes: 140,
  },
  {
    id: 'hotel-1',
    date: '2025-01-06',
    category: '住宿',
    service_name: '京都旅館',
    departure_country: 'JP',
    arrival_country: 'JP',
    distance_km: 0,
  },
  {
    id: 'sight-1',
    date: '2025-01-07',
    category: '觀光',
    service_name: '伏見稻荷',
    departure_country: 'JP',
    distance_km: 0,
  },
];

test('getPlaceType classifies airports, stations, hotels, and attractions', () => {
  assert.equal(getPlaceType('航空'), 'airport');
  assert.equal(getPlaceType('住宿'), 'hotel');
  assert.equal(getPlaceType('觀光'), 'attraction');
  assert.equal(getPlaceType('新幹線'), 'station');
});

test('getContinent classifies Maldives as Asia', () => {
  assert.equal(getContinent('MV'), 'Asia');
});

test('buildDashboardStats emphasizes flights and cumulative distance by date', () => {
  const stats = buildDashboardStats(trips);

  assert.equal(stats.totalTrips, 5);
  assert.equal(stats.totalKm, 11273);
  assert.equal(stats.flight.count, 2);
  assert.equal(stats.flight.km, 10760);
  assert.equal(stats.flight.longest.serviceName, 'JL51');
  assert.deepEqual(stats.cumulativeDistance.map(point => point.date), [
    '2025-01-03',
    '2025-01-05',
    '2025-01-09',
  ]);
  assert.deepEqual(stats.cumulativeDistance.map(point => point.cumKm), [2960, 3473, 11273]);
  assert.deepEqual(stats.cumulativeDistance.map(point => point.timestamp), [
    Date.parse('2025-01-03T00:00:00Z'),
    Date.parse('2025-01-05T00:00:00Z'),
    Date.parse('2025-01-09T00:00:00Z'),
  ]);
});

test('buildDashboardStats excludes future trips from all aggregates', () => {
  const stats = buildDashboardStats([
    ...trips,
    {
      id: 'future-flight',
      date: '2025-02-01',
      category: '航空',
      service_name: 'Future',
      departure_station: 'MLE',
      departure_country: 'MV',
      arrival_station: 'HKG',
      arrival_country: 'HK',
      distance_km: 4800,
      duration_minutes: 420,
    },
  ], { today: '2025-01-10' });

  assert.equal(stats.totalTrips, 5);
  assert.equal(stats.totalKm, 11273);
  assert.equal(stats.flight.count, 2);
  assert.deepEqual([...stats.visitedCountries].sort(), ['AU', 'HK', 'JP']);
});

test('buildDashboardStats counts each country once per trip for visited countries', () => {
  const stats = buildDashboardStats(trips);

  assert.deepEqual([...stats.visitedCountries].sort(), ['AU', 'HK', 'JP']);
  assert.equal(stats.countryRankings.find(country => country.country === 'JP').trips, 5);
  assert.equal(stats.countryRankings.find(country => country.country === 'HK').trips, 1);
});

test('buildDashboardStats counts transport endpoints and special category places', () => {
  const stats = buildDashboardStats(trips);

  assert.equal(stats.placeTotals.airport, 4);
  assert.equal(stats.placeTotals.station, 2);
  assert.equal(stats.placeTotals.hotel, 1);
  assert.equal(stats.placeTotals.attraction, 1);
  assert.equal(stats.topPlaces.find(place => place.name === 'HKG').type, 'airport');
  assert.equal(stats.topPlaces.find(place => place.name === '京都旅館').type, 'hotel');
  assert.equal(stats.topPlaces.find(place => place.name === '伏見稻荷').country, 'JP');
  assert.equal(stats.countryPlaceStats.find(country => country.country === 'JP').distinctPlaces, 6);
});

test('buildDashboardStats keeps every historical month for chart brushing', () => {
  const monthlyTrips = Array.from({ length: 30 }, (_, index) => {
    const date = new Date(Date.UTC(2023, index, 1));
    return {
      id: `month-${index}`,
      date: `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-01`,
      category: '普通',
      service_name: `Local ${index}`,
      departure_station: `A${index}`,
      arrival_station: `B${index}`,
      distance_km: 10,
      duration_minutes: 60,
    };
  });

  const stats = buildDashboardStats(monthlyTrips, { today: '2025-06-01' });

  assert.equal(stats.monthlyData.length, 30);
  assert.equal(stats.monthlyData[0].month, '2023-01');
  assert.equal(stats.monthlyData.at(-1).month, '2025-06');
});

test('buildDashboardStats fills months with no trips for a continuous monthly axis', () => {
  const stats = buildDashboardStats([
    {
      id: 'jan',
      date: '2025-01-10',
      category: '普通',
      service_name: 'January',
      departure_station: 'A',
      arrival_station: 'B',
      distance_km: 100,
      duration_minutes: 60,
    },
    {
      id: 'mar',
      date: '2025-03-10',
      category: '普通',
      service_name: 'March',
      departure_station: 'C',
      arrival_station: 'D',
      distance_km: 300,
      duration_minutes: 180,
    },
  ], { today: '2025-04-01' });

  assert.deepEqual(stats.monthlyData.map(row => row.month), ['2025-01', '2025-02', '2025-03']);
  assert.deepEqual(stats.monthlyData.map(row => row.count), [1, 0, 1]);
  assert.deepEqual(stats.monthlyData.map(row => row.km), [100, 0, 300]);
  assert.deepEqual(stats.monthlyData.map(row => row.hours), [1, 0, 3]);
});
