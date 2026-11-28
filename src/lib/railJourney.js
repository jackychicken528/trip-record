import { t } from './i18n.js';
import { railLegKey } from './railMetadata.js';
export { RAIL_TRIP_FIELDS, tripScheduleKey, railLegKey, linkedJourneyIsCurrent, isRailTrip, favoriteRouteKey } from './railMetadata.js';
import tzlookup from '@photostructure/tz-lookup';
import { parseEurailTripJson } from './textImport.js';
import { cleanStationName, stationGroup, stationNameResolver } from './stationNames.js';
import { currencyForCountry } from './countryCurrency.js';
import { countryCodeAt } from './railPlanner/passCoverage.js';
import { getTransportTypes, getTripTransportType } from './tripHelpers.js';
import { trainBadgeClass, trainTripCategory } from './railPlanner/journey-planner.js';








function wallClockValue(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(value || '');
  if (!match) return NaN;
  const [, year, month, day, hour, minute] = match.map(Number);
  const result = Date.UTC(year, month - 1, day, hour, minute);
  return new Date(result).toISOString().slice(0, 16) === value.slice(0, 16) ? result : NaN;
}

export function stationOffsetOptions(point) {
  const local = wallClockValue(point?.dateTimeInISO);
  if (!Number.isFinite(local)) return [];
  let zone = point.timeZone;
  if (!zone) {
    const { lat, lon } = point.geocoordinates || {};
    if (typeof lat !== 'number' || typeof lon !== 'number') return [];
    try { zone = tzlookup(lat, lon); } catch { return []; }
  }
  try {
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    });
    const localAt = instant => {
      const parts = Object.fromEntries(formatter.formatToParts(instant).map(part => [part.type, part.value]));
      return Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute);
    };
    const offsets = new Set();
    for (let hours = -36; hours <= 36; hours += 6) {
      const sample = local + hours * 3600000;
      offsets.add((localAt(sample) - sample) / 3600000);
    }
    return [...offsets].filter(offset => localAt(local - offset * 3600000) === local).sort((a, b) => a - b);
  } catch { return []; }
}

// Non-rail Transitous legs are saved under the built-in city/bus/water types.
const MODE_CATEGORIES = {
  SUBWAY: ['main-city-rail', '地鐵'], METRO: ['main-city-rail', '地鐵'], TRAM: ['main-city-rail', '路面電車'],
  FUNICULAR: ['main-city-rail', '其他'], AERIAL_LIFT: ['main-other', '其他'], BUS: ['main-bus', '巴士'],
  COACH: ['main-bus', '巴士'], FERRY: ['main-water', '渡輪'], AIRPLANE: ['main-air', '航空'], OTHER: ['main-other', '其他'],
};

export { cleanStationName };

// New trips take the name earlier trips already use for the same station.
// A leg kept from the journey being edited keeps its saved names, so its
// schedule key (and the trip's identity) does not change.
export function withExistingStationNames(entries, trips = [], record = null, settings = null) {
  const resolve = stationNameResolver(trips.filter(trip => !trip?._shared),
    { groupOf: trip => stationGroup(trip, getTripTransportType(trip, settings).main?.icon) });
  return entries.map(entry => {
    const previous = record?.entries?.find(item => item.leg_key === entry.legKey);
    const original = previous && trips.find(trip => trip.id === previous.trip_id && !trip.trashed_at);
    const trip = { ...entry.trip };
    for (const side of ['departure', 'arrival']) {
      trip[`${side}_station`] = original?.[`${side}_station`] || resolve(trip, side) || trip[`${side}_station`];
    }
    return { ...entry, trip };
  });
}

export function convertRailJourney(journey, settings, overrides = {}) {
  const types = getTransportTypes(settings);
  return (journey?.legs || []).flatMap((leg, legIndex) => {
    if (leg.type !== 'TRAIN_TRAVEL') return [];
    const trip = parseEurailTripJson({ ...journey, legs: [leg] })[0];
    if (!trip) throw new Error(t("列車資料缺少有效的車站或日期時間。"));
    const modeCategory = MODE_CATEGORIES[leg.transport?.mode];
    // The category follows the result badge (HSR, IC, NT, EXP, T, METRO, BUS, FERRY).
    const category = trainTripCategory(leg) || modeCategory?.[1]
      || String(leg.transport?.type || '').trim() || String(leg.trainType || '').trim() || 'Train';
    const matchesCategory = value => String(value || '').trim().toLocaleLowerCase() === category.toLocaleLowerCase();
    const matchedMain = types.find(type => type.subtypes.some(subtype => matchesCategory(subtype.name)
      || subtype.legacy_names?.some(matchesCategory)));
    const subtype = matchedMain?.subtypes.find(subtype => matchesCategory(subtype.name)
      || subtype.legacy_names?.some(matchesCategory));
    const highSpeed = trainBadgeClass(leg) === 'high-speed'
      || /HIGH[_ ]SPEED|Frecciarossa|Italo/i.test(`${leg.trainType || ''} ${leg.transport?.type || ''} ${leg.transport?.code || ''}`);
    const cityTransit = trainBadgeClass(leg) === 'city-transit';
    const main = matchedMain || (modeCategory && types.find(type => type.id === modeCategory[0]))
      || (cityTransit && types.find(type => type.id === 'main-city-rail'))
      || types.find(type => type.id === (highSpeed ? 'main-high-speed-rail' : 'main-rail'))
      || types.find(type => type.icon === (highSpeed ? 'train-fast' : 'train'));
    for (const field of ['departure_station', 'arrival_station']) trip[field] = cleanStationName(trip[field]) || trip[field];
    // The fare is in the departure country's currency. Eurail quotes reservation
    // fees in EUR; the amount is kept as it is and only the currency changes.
    const localCurrency = currencyForCountry(trip.departure_country) || currencyForCountry(countryCodeAt(leg.start?.geocoordinates));
    if (localCurrency) trip.fare_currency = localCurrency;
    Object.assign(trip, { category, category_id: subtype?.id || null, main_category_id: main?.id || 'main-rail',
      departure_station_id: leg.start.id || null, arrival_station_id: leg.end.id || null });
    const issues = [];
    for (const [side, point] of [['departure', leg.start], ['arrival', leg.end]]) {
      const key = `${legIndex}:${side}`;
      const override = overrides[key];
      const options = stationOffsetOptions(point);
      const explicit = override !== undefined && override !== '' && override !== null;
      const offset = explicit ? Number(override) : options.length === 1 ? options[0] : undefined;
      // Eurail's trailing Z is a request/response format, not a UTC assertion.
      delete trip[`${side}_tz_offset`];
      if (offset === undefined || !Number.isFinite(offset) || Math.abs(offset) > 14) {
        issues.push({ key, side, station: point.station, options, reason: options.length > 1 ? t("夏令時間重複時段，請確認 UTC 偏移") : t("無法確認時區，請填入 UTC 偏移") });
      } else trip[`${side}_tz_offset`] = offset;
    }
    trip.arrival_day_offset = Math.round((Date.parse(`${leg.end.dateTimeInISO.slice(0, 10)}T00:00Z`)
      - Date.parse(`${leg.start.dateTimeInISO.slice(0, 10)}T00:00Z`)) / 86400000);
    if (!issues.length) {
      const duration = (wallClockValue(leg.end.dateTimeInISO) - wallClockValue(leg.start.dateTimeInISO)) / 60000
        - (trip.arrival_tz_offset - trip.departure_tz_offset) * 60;
      if (!Number.isFinite(duration) || duration <= 0) throw new Error(t("列車到達時間必須晚於出發時間，請確認日期及時區。"));
      trip.duration_minutes = duration;
    }
    return [{ trip, legIndex, legKey: railLegKey(leg), issues }];
  });
}





export function standaloneJourney(trip, origin, destination) {
  if (!origin?.id || !destination?.id || !/^\d{4}-\d{2}-\d{2}$/.test(trip.date || '')
    || !/^([01]\d|2[0-3]):[0-5]\d$/.test(trip.departure_time || '')
    || !/^([01]\d|2[0-3]):[0-5]\d$/.test(trip.arrival_time || '')
    || !Number.isInteger(Number(trip.arrival_day_offset || 0)) || Number(trip.arrival_day_offset || 0) < 0) {
    throw new Error(t("請確認兩端車站、日期、出發及到達時間。"));
  }
  const arrivalDate = new Date(Date.parse(`${trip.date}T00:00Z`) + Number(trip.arrival_day_offset || 0) * 86400000).toISOString().slice(0, 10);
  const point = (station, timestamp, country) => ({ station: station.station, id: station.id, country, geocoordinates: station.geocoordinates, dateTimeInISO: timestamp });
  const leg = { id: `manual-${trip.id}`, type: 'TRAIN_TRAVEL',
    start: point(origin, `${trip.date}T${trip.departure_time}:00`, trip.departure_country),
    end: point(destination, `${arrivalDate}T${trip.arrival_time}:00`, trip.arrival_country),
    transport: { type: 'Train', operatorName: trip.service_name },
    duration: { hours: Math.floor(Number(trip.duration_minutes || 0) / 60), minutes: Number(trip.duration_minutes || 0) % 60 } };
  return { id: `standalone-${trip.id}`, departure: leg.start.dateTimeInISO, arrival: leg.end.dateTimeInISO, duration: leg.duration, legs: [leg] };
}
