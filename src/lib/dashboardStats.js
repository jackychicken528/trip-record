import { t, getLocale, getLanguage } from './i18n.js';
import { getTripCountryCodes } from './countryCodes.js';
import { getTransportTypes, getTripTransportType } from './tripHelpers.js';
import { filterActiveTrips } from './trashTrips.js';
import { stationGroup, unifyStationNames } from './stationNames.js';

export const CONTINENTS = {
  Asia: ['JP','CN','KR','TW','HK','MO','SG','TH','VN','MY','ID','PH','IN','PK','BD','LK','NP','MM','KH','LA','BN','MV','MN','KZ','UZ','TJ','TM','KG','AZ','GE','AM','AF','IR','IQ','SA','AE','QA','KW','BH','OM','YE','JO','LB','SY','IL','PS','CY','TR'],
  Europe: ['GB','FR','DE','IT','ES','PT','NL','BE','CH','AT','SE','NO','DK','FI','IS','IE','PL','CZ','SK','HU','RO','BG','HR','SI','RS','BA','ME','MK','AL','GR','LU','LV','LT','EE','BY','UA','MD','MT','LI','MC','AD','SM','VA'],
  'North America': ['US','CA','MX','GT','BZ','HN','SV','NI','CR','PA','CU','JM','HT','DO','PR','TT','BB','LC','VC','GD','AG','DM','KN','BS'],
  'South America': ['BR','AR','CL','CO','PE','VE','EC','BO','PY','UY','GY','SR','GF'],
  Africa: ['ZA','NG','KE','ET','EG','MA','TN','DZ','LY','GH','TZ','UG','ZM','ZW','MZ','AO','CM','SN','CI','ML','BF','NE','TD','SO','SD','SS','ER','DJ','RW','BI','MW','NA','BW','LS','SZ','GA','CG','CD','CF','GN','SL','LR','TG','BJ','GM','GW','CV','ST','KM','MG','MU','SC','RE'],
  Oceania: ['AU','NZ','FJ','PG','SB','VU','WS','TO','KI','FM','PW','MH','NR','TV'],
};

const SPECIAL_CATEGORIES = ['住宿', '觀光'];
const PLACE_TYPE_LABELS = {
  airport: '機場',
  station: '車站',
  hotel: '住宿',
  attraction: '景點',
};

function numberValue(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function getTodayDateString() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function isHistoricalTrip(trip, today) {
  const date = String(trip?.date || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return true;
  return date <= today;
}

function dateTimestamp(date) {
  const timestamp = Date.parse(`${String(date || '').slice(0, 10)}T00:00:00Z`);
  return Number.isFinite(timestamp) ? timestamp : null;
}

function isTripInDateRange(trip, dateFrom, dateTo) {
  if (!dateFrom && !dateTo) return true;
  const date = String(trip?.date || '').slice(0, 10);
  const timestamp = dateTimestamp(date);
  if (timestamp === null || new Date(timestamp).toISOString().slice(0, 10) !== date) return false;
  return (!dateFrom || date >= dateFrom) && (!dateTo || date <= dateTo);
}

function parseMonthKey(month) {
  const match = String(month || '').match(/^(\d{4})-(\d{2})$/);
  if (!match) return null;
  const year = Number(match[1]);
  const monthIndex = Number(match[2]) - 1;
  if (!Number.isInteger(year) || monthIndex < 0 || monthIndex > 11) return null;
  return { year, monthIndex };
}

function nextMonthKey(month) {
  const parsed = parseMonthKey(month);
  if (!parsed) return '';
  const date = new Date(Date.UTC(parsed.year, parsed.monthIndex + 1, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

function buildContinuousMonthlyData(monthlyMap) {
  const monthKeys = [...monthlyMap.keys()]
    .filter(month => parseMonthKey(month))
    .sort((a, b) => a.localeCompare(b));

  if (monthKeys.length === 0) return [];

  const rows = [];
  const endMonth = monthKeys.at(-1);
  for (let month = monthKeys[0]; month && month <= endMonth; month = nextMonthKey(month)) {
    const row = monthlyMap.get(month) || { month, count: 0, km: 0, minutes: 0 };
    rows.push({
      ...row,
      km: Math.round(row.km),
      hours: Math.round(row.minutes / 60),
    });
  }
  return rows;
}

function incrementMap(map, key, amount = 1) {
  if (!key) return;
  map.set(key, (map.get(key) || 0) + amount);
}

function getRouteKey(trip) {
  const dep = String(trip?.departure_station || '').trim();
  const arr = String(trip?.arrival_station || '').trim();
  if (!dep || !arr || dep === arr) return '';
  return `${dep} → ${arr}`;
}

function topRouteRows(map, limit = Infinity) {
  const rows = [...map.entries()]
    .map(([route, count]) => ({ route, count }))
    .sort((a, b) => b.count - a.count || a.route.localeCompare(b.route));
  return Number.isFinite(limit) ? rows.slice(0, limit) : rows;
}

function addPlace(placeMap, countryPlaceMap, place) {
  const name = String(place.name || '').trim();
  if (!name) return;
  const key = `${place.type}:${place.country || 'UNKNOWN'}:${name}`;
  const existing = placeMap.get(key) || {
    name,
    country: place.country || '',
    type: place.type,
    typeLabel: PLACE_TYPE_LABELS[place.type] || place.type,
    count: 0,
  };
  existing.count += 1;
  placeMap.set(key, existing);

  if (place.country) {
    if (!countryPlaceMap.has(place.country)) countryPlaceMap.set(place.country, new Map());
    countryPlaceMap.get(place.country).set(key, existing);
  }
}

export function getContinent(countryCode) {
  for (const [continent, codes] of Object.entries(CONTINENTS)) {
    if (codes.includes(countryCode)) return continent;
  }
  return 'Other';
}

export function getPlaceType(categoryOrTrip) {
  const trip = typeof categoryOrTrip === 'object' ? categoryOrTrip : null;
  if (trip?.main_category_id === 'main-air') return 'airport';
  if (trip?.main_category_id === 'main-hotel') return 'hotel';
  if (trip?.main_category_id === 'main-attraction') return 'attraction';
  const category = typeof categoryOrTrip === 'object' ? categoryOrTrip?.category : categoryOrTrip;
  if (category === '航空') return 'airport';
  if (category === '住宿') return 'hotel';
  if (category === '觀光') return 'attraction';
  return 'station';
}

function isSpecialTrip(trip) {
  return SPECIAL_CATEGORIES.includes(trip?.category)
    || ['main-hotel', 'main-attraction'].includes(trip?.main_category_id);
}

// The dashboard supplies trips after applying its shared date range. Each
// highlight card can then select a main transport type independently.
export function buildTransportHighlights(trips = [], { mainCategoryId = 'all', settings = null } = {}) {
  const types = getTransportTypes(settings);
  const places = new Set();
  const routes = new Set();
  const summary = {
    count: 0, km: 0, minutes: 0, distanceCount: 0, timedCount: 0,
    domestic: 0, international: 0, unknownCountry: 0, sixHoursOrMore: 0,
    shortestDistance: null, longestDistance: null, shortestTime: null, longestTime: null,
  };

  // Station variants from different timetable feeds count as one place.
  unifyStationNames(filterActiveTrips(trips).map(trip => {
    const main = trip._dashboardMain
      || types.find(type => type.id === trip.main_category_id)
      || getTripTransportType(trip, settings).main;
    return { ...trip, main_category_id: main.id, _dashboardMain: main };
  }), { groupOf: trip => stationGroup(trip, trip._dashboardMain?.icon) }).forEach(trip => {
    const main = trip._dashboardMain;
    const resolvedTrip = trip;
    if (isSpecialTrip(resolvedTrip) || (mainCategoryId !== 'all' && main.id !== mainCategoryId)) return;

    const km = Math.max(0, numberValue(trip.distance_km));
    const minutes = Math.max(0, numberValue(trip.duration_minutes));
    const route = getRouteKey(trip);
    const record = {
      id: trip.id, serviceName: trip.service_name || trip.category || main.name,
      route, km, minutes, date: trip.date, icon: main.icon, mainCategoryName: main.name,
    };
    summary.count += 1;
    summary.km += km;
    summary.minutes += minutes;
    if (km > 0) {
      summary.distanceCount += 1;
      if (!summary.shortestDistance || km < summary.shortestDistance.km) summary.shortestDistance = record;
      if (!summary.longestDistance || km > summary.longestDistance.km) summary.longestDistance = record;
    }
    if (minutes > 0) {
      summary.timedCount += 1;
      if (!summary.shortestTime || minutes < summary.shortestTime.minutes) summary.shortestTime = record;
      if (!summary.longestTime || minutes > summary.longestTime.minutes) summary.longestTime = record;
    }
    if (minutes >= 360) summary.sixHoursOrMore += 1;
    const countries = getTripCountryCodes(trip);
    if (countries.length !== 2) summary.unknownCountry += 1;
    else if (countries[0] === countries[1]) summary.domestic += 1;
    else summary.international += 1;
    if (route) routes.add(route);
    const placeType = getPlaceType(resolvedTrip);
    for (const endpoint of ['departure', 'arrival']) {
      const name = String(trip[`${endpoint}_station`] || '').trim();
      if (name) places.add(`${placeType}:${trip[`${endpoint}_country`] || 'UNKNOWN'}:${name}`);
    }
  });

  return {
    ...summary,
    km: Math.round(summary.km),
    averageKm: summary.distanceCount ? Math.round(summary.km / summary.distanceCount) : 0,
    averageMinutes: summary.timedCount ? Math.round(summary.minutes / summary.timedCount) : 0,
    placeCount: places.size,
    routeCount: routes.size,
  };
}

export function buildDashboardStats(trips = [], options = {}) {
  const today = String(options.today || getTodayDateString()).slice(0, 10);
  const dateFrom = String(options.dateFrom || '').slice(0, 10);
  const dateTo = String(options.dateTo || '').slice(0, 10);
  const types = getTransportTypes(options.settings);
  // Types are resolved first so station variants merge within the same kind
  // of transport; variants from different timetable feeds count as one place.
  const historicalTrips = unifyStationNames(filterActiveTrips(trips).map(trip => {
    const type = getTripTransportType(trip, options.settings);
    const main = types.find(row => row.id === trip.main_category_id) || type.main;
    return { ...trip, main_category_id: main.id, _dashboardMain: main };
  }), { groupOf: trip => stationGroup(trip, trip._dashboardMain?.icon) }).filter(trip => isHistoricalTrip(trip, today) && isTripInDateRange(trip, dateFrom, dateTo));
  const totalTrips = historicalTrips.length;
  const totalKm = Math.round(historicalTrips.reduce((sum, trip) => sum + numberValue(trip.distance_km), 0));
  const totalMinutes = historicalTrips.reduce((sum, trip) => sum + numberValue(trip.duration_minutes), 0);
  const sortedTrips = [...historicalTrips].sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));

  let runningKm = 0;
  const cumulativeDistance = sortedTrips
    .filter(trip => numberValue(trip.distance_km) > 0)
    .map(trip => {
      runningKm += numberValue(trip.distance_km);
      return {
        date: trip.date,
        timestamp: dateTimestamp(trip.date),
        trip: trip.service_name || trip.trip_name || '',
        cumKm: Math.round(runningKm),
      };
    });

  const monthlyMap = new Map();
  const yearlyMap = new Map();
  const categoryMap = new Map();
  const routeMap = new Map();
  const routeDistanceMap = new Map();
  const flightRouteMap = new Map();
  const countryMap = new Map();
  const countryTripMap = new Map();
  const continentMap = new Map();
  const placeMap = new Map();
  const countryPlaceMap = new Map();
  const placeTotals = { airport: 0, station: 0, hotel: 0, attraction: 0 };
  let tripsWithoutCountry = 0;
  let flightKm = 0;
  let flightMinutes = 0;
  let flightCount = 0;
  let longestFlight = null;
  let longestNonFlight = null;
  let shortestFlight = null;
  let longestFlightTime = null;
  let shortestFlightTime = null;
  let domesticFlights = 0;
  let internationalFlights = 0;
  let longHaulFlights = 0;
  let timedFlights = 0;
  let transportMinutes = 0;
  const weekdayData = Array.from({ length: 7 }, (_, day) => ({ day: getLanguage() === 'zh-Hant' ? `週${['日', '一', '二', '三', '四', '五', '六'][day]}` : new Intl.DateTimeFormat(getLocale(), { weekday: 'short', timeZone: 'UTC' }).format(new Date(Date.UTC(2023, 0, 1 + day))), count: 0, km: 0, hours: 0 }));

  historicalTrips.forEach(trip => {
    const km = numberValue(trip.distance_km);
    const minutes = numberValue(trip.duration_minutes);
    const month = String(trip.date || '').slice(0, 7);
    const year = String(trip.date || '').slice(0, 4);
    const route = getRouteKey(trip);
    const isFlight = getPlaceType(trip) === 'airport';
    const countryCodes = [...new Set(getTripCountryCodes(trip))];
    const timestamp = dateTimestamp(trip.date);
    if (timestamp !== null) {
      const weekday = weekdayData[new Date(timestamp).getUTCDay()];
      weekday.count += 1;
      weekday.km += km;
      weekday.hours += minutes / 60;
    }
    if (!isSpecialTrip(trip)) transportMinutes += minutes;

    if (month) {
      const data = monthlyMap.get(month) || { month, count: 0, km: 0, minutes: 0 };
      data.count += 1;
      data.km += km;
      data.minutes += minutes;
      monthlyMap.set(month, data);
    }
    if (year) {
      const data = yearlyMap.get(year) || { year, count: 0, km: 0, hours: 0 };
      data.count += 1;
      data.km += km;
      data.hours += minutes / 60;
      yearlyMap.set(year, data);
    }

    const main = trip._dashboardMain;
    const categoryKey = main.id;
    const categoryData = categoryMap.get(categoryKey) || { name: main.name, mainCategoryId: main.id, icon: main.icon, count: 0, minutes: 0, km: 0 };
    categoryData.count += 1;
    categoryData.minutes += minutes;
    categoryData.km += km;
    categoryMap.set(categoryKey, categoryData);

    incrementMap(routeMap, route);
    incrementMap(routeDistanceMap, route, km);
    if (isFlight) incrementMap(flightRouteMap, route);

    if (countryCodes.length === 0) {
      tripsWithoutCountry += 1;
    } else {
      countryCodes.forEach(country => {
        incrementMap(countryTripMap, country);
        const cont = getContinent(country);
        if (!continentMap.has(cont)) continentMap.set(cont, new Set());
        continentMap.get(cont).add(country);
      });
    }

    getTripCountryCodes(trip).forEach(country => incrementMap(countryMap, country));

    if (isFlight) {
      flightKm += km;
      flightMinutes += minutes;
      flightCount += 1;
      if (getTripCountryCodes(trip).length === 2) {
        if (countryCodes.length === 1) domesticFlights += 1;
        else internationalFlights += 1;
      }
      if (minutes >= 360) longHaulFlights += 1;
      const flightRow = { serviceName: trip.service_name || t("未命名航班"), route, km, minutes, date: trip.date };
      if (minutes > 0) {
        timedFlights += 1;
        if (!longestFlightTime || minutes > longestFlightTime.minutes) longestFlightTime = flightRow;
        if (!shortestFlightTime || minutes < shortestFlightTime.minutes) shortestFlightTime = flightRow;
      }
      if (km > 0 && (!shortestFlight || km < shortestFlight.km)) shortestFlight = flightRow;
      if (km > 0 && (!longestFlight || km > longestFlight.km)) {
        longestFlight = {
          serviceName: trip.service_name || t("未命名航班"),
          route,
          km,
          date: trip.date,
        };
      }
    } else if (km > 0 && (!longestNonFlight || km > longestNonFlight.km)) {
      longestNonFlight = {
        serviceName: trip.service_name || trip.category || t("未命名行程"),
        route,
        km: Math.round(km),
        date: trip.date,
      };
    }

    const placeType = getPlaceType(trip);
    if (isSpecialTrip(trip)) {
      const country = countryCodes[0] || '';
      addPlace(placeMap, countryPlaceMap, {
        name: trip.service_name,
        country,
        type: placeType,
      });
      placeTotals[placeType] += 1;
      return;
    }

    if (trip.departure_station) {
      addPlace(placeMap, countryPlaceMap, {
        name: trip.departure_station,
        country: trip.departure_country || '',
        type: placeType,
      });
      placeTotals[placeType] += 1;
    }
    if (trip.arrival_station) {
      addPlace(placeMap, countryPlaceMap, {
        name: trip.arrival_station,
        country: trip.arrival_country || '',
        type: placeType,
      });
      placeTotals[placeType] += 1;
    }
  });

  const monthlyData = buildContinuousMonthlyData(monthlyMap);
  const yearlyData = [...yearlyMap.values()]
    .sort((a, b) => a.year.localeCompare(b.year))
    .map(row => ({ ...row, km: Math.round(row.km), hours: Math.round(row.hours) }));
  const categoryData = [...categoryMap.values()]
    .map(row => ({ ...row, hours: Math.round(row.minutes / 60) }))
    .sort((a, b) => b.count - a.count);
  const topPlaces = [...placeMap.values()]
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  const countryPlaceStats = [...countryPlaceMap.entries()]
    .map(([country, places]) => {
      const rows = [...places.values()];
      return {
        country,
        distinctPlaces: rows.length,
        visits: rows.reduce((sum, place) => sum + place.count, 0),
        airports: rows.filter(place => place.type === 'airport').length,
        stations: rows.filter(place => place.type === 'station').length,
        hotels: rows.filter(place => place.type === 'hotel').length,
        attractions: rows.filter(place => place.type === 'attraction').length,
      };
    })
    .sort((a, b) => b.distinctPlaces - a.distinctPlaces || b.visits - a.visits);

  return {
    totalTrips,
    trips: historicalTrips,
    totalKm,
    totalMinutes,
    transportMinutes,
    activeMonths: monthlyMap.size,
    tripsPerActiveMonth: monthlyMap.size ? Math.round((totalTrips / monthlyMap.size) * 10) / 10 : 0,
    averageKmPerTrip: totalTrips ? Math.round(totalKm / totalTrips) : 0,
    cumulativeDistance,
    monthlyData,
    yearlyData,
    weekdayData,
    categoryData,
    flight: {
      count: flightCount,
      km: Math.round(flightKm),
      minutes: flightMinutes,
      averageKm: flightCount ? Math.round(flightKm / flightCount) : 0,
      longest: longestFlight,
      shortest: shortestFlight,
      longestTime: longestFlightTime,
      shortestTime: shortestFlightTime,
      domestic: domesticFlights,
      international: internationalFlights,
      unknownCountry: flightCount - domesticFlights - internationalFlights,
      longHaul: longHaulFlights,
      averageMinutes: timedFlights ? Math.round(flightMinutes / timedFlights) : 0,
      topRoutes: topRouteRows(flightRouteMap),
    },
    longestNonFlight,
    topRoutes: topRouteRows(routeMap),
    topRouteDistances: [...routeDistanceMap.entries()].map(([route, km]) => ({ route, km: Math.round(km), count: routeMap.get(route) || 0 })).sort((a, b) => b.km - a.km || a.route.localeCompare(b.route)),
    mostCommonRoute: topRouteRows(routeMap, 1)[0] || null,
    visitedCountries: new Set(countryTripMap.keys()),
    countryRankings: [...countryTripMap.entries()]
      .map(([country, trips]) => ({
        country,
        trips,
        endpointCount: countryMap.get(country) || trips,
        continent: getContinent(country),
      }))
      .sort((a, b) => b.trips - a.trips || a.country.localeCompare(b.country)),
    continentStats: Object.entries(CONTINENTS)
      .map(([continent, codes]) => ({
        continent,
        visited: continentMap.get(continent)?.size || 0,
        total: codes.length,
      }))
      .filter(row => row.visited > 0),
    totalCountries: Object.values(CONTINENTS).flat().length,
    tripsWithoutCountry,
    placeTotals,
    topPlaces,
    countryPlaceStats,
  };
}
