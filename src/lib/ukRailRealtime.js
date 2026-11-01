import tzlookup from '@photostructure/tz-lookup';
import { t } from './i18n.js';
import { normalizeRailRefreshProfile } from './railRefreshProfile.js';
const MINUTE = 60_000;
const LONDON = 'Europe/London';
const railCategories = /^(特急|新快速|急行|普通|準急|特快|快速|市域鐵路|高速鐵路|鐵路|火車|列車|national rail|rail|train)$/i;
const excludedServices = /underground|\btube\b|\bmetro\b|\btram\b|\bdlr\b|地鐵|地下鐵|輕軌|路面電車/i;
// Countries whose trains Transitous can report on, with a fallback zone for
// trips that have neither an explicit UTC offset nor station coordinates.
const CET_COUNTRIES = ['FR', 'BE', 'NL', 'LU', 'DE', 'CH', 'LI', 'AT', 'IT', 'SM', 'VA', 'MC', 'AD', 'ES', 'DK', 'NO', 'SE', 'PL', 'CZ', 'SK', 'HU', 'SI', 'HR', 'BA', 'RS', 'ME', 'MK', 'AL', 'XK', 'MT'];
const EUROPEAN_RAIL_ZONES = {
  ...Object.fromEntries(CET_COUNTRIES.map(code => [code, 'Europe/Berlin'])),
  GB: LONDON, IE: 'Europe/Dublin', PT: 'Europe/Lisbon', FI: 'Europe/Helsinki', EE: 'Europe/Tallinn',
  LV: 'Europe/Riga', LT: 'Europe/Vilnius', RO: 'Europe/Bucharest', BG: 'Europe/Sofia', GR: 'Europe/Athens',
  UA: 'Europe/Kyiv', MD: 'Europe/Chisinau',
};

function countryCode(value) {
  const code = String(value || '').trim().toUpperCase();
  return code === 'UK' ? 'GB' : code;
}

function isRealtimeRailCandidate(trip) {
  if (!trip || trip.trashed_at) return false;
  if (excludedServices.test(`${trip.category || ''} ${trip.service_name || ''}`)) return false;
  return ['main-rail', 'main-high-speed-rail'].includes(trip.main_category_id)
    || trip._nationalRail === true || railCategories.test(String(trip.category || '').trim());
}

// Domestic Great Britain trains use RTT; other European trains, including
// Eurostar from London, use Transitous.
export function railRealtimeProvider(trip) {
  if (!isRealtimeRailCandidate(trip)) return null;
  const departure = countryCode(trip.departure_country);
  const arrival = countryCode(trip.arrival_country);
  if (departure === 'GB' && arrival === 'GB') return 'rtt';
  return EUROPEAN_RAIL_ZONES[departure] && EUROPEAN_RAIL_ZONES[arrival] ? 'transitous' : null;
}

export function isUkRailTrip(trip) {
  return railRealtimeProvider(trip) === 'rtt';
}

export function isRealtimeRailTrip(trip) {
  return railRealtimeProvider(trip) != null;
}

// A station's zone is an IANA name or a fixed offset in minutes east of UTC.
// RTT trains always use London time; otherwise an explicit trip offset wins,
// then the station coordinates, then the country.
export function railStationTimeZone(trip, activity) {
  if (railRealtimeProvider(trip) === 'rtt') return LONDON;
  const offset = trip?.[`${activity}_tz_offset`];
  if (offset !== '' && offset != null) {
    const hours = Number(offset);
    if (Number.isFinite(hours) && Math.abs(hours) <= 14) return Math.round(hours * 60);
  }
  const lat = trip?.[`${activity}_lat`];
  const lng = trip?.[`${activity}_lng`];
  if (lat !== '' && lat != null && lng !== '' && lng != null && Number.isFinite(Number(lat)) && Number.isFinite(Number(lng))) {
    try { return tzlookup(Number(lat), Number(lng)); } catch { /* fall back to the country */ }
  }
  return EUROPEAN_RAIL_ZONES[countryCode(trip?.[`${activity}_country`])] || LONDON;
}

const formatters = new Map();
function zonedParts(timestamp, zone) {
  if (typeof zone === 'number') {
    const iso = new Date(timestamp + zone * MINUTE).toISOString();
    return { date: iso.slice(0, 10), time: iso.slice(11, 16) };
  }
  if (!formatters.has(zone)) {
    formatters.set(zone, new Intl.DateTimeFormat('en-GB', {
      timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }));
  }
  const parts = Object.fromEntries(formatters.get(zone).formatToParts(timestamp).map(p => [p.type, p.value]));
  return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` };
}

// Converts a station wall-clock time to a timestamp. A repeated autumn hour
// resolves to its first occurrence; a skipped spring hour is invalid.
export function railLocalTimestamp(date, time, zone = LONDON) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '') || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time || '')) return NaN;
  const base = Date.parse(`${date}T${time}:00Z`);
  if (!Number.isFinite(base) || new Date(base).toISOString().slice(0, 10) !== date) return NaN;
  if (typeof zone === 'number') return base - zone * MINUTE;
  try {
    const offsetAt = at => { const p = zonedParts(at, zone); return Date.parse(`${p.date}T${p.time}:00Z`) - at; };
    const candidates = [...new Set([base - offsetAt(base - 720 * MINUTE), base - offsetAt(base + 720 * MINUTE)])]
      .filter(at => { const p = zonedParts(at, zone); return p.date === date && p.time === time; });
    return candidates.length ? Math.min(...candidates) : NaN;
  } catch {
    return NaN;
  }
}

// All RTT requests use the station's wall clock, independent of the browser zone.
export function ukRailTimestamp(date, time) {
  return railLocalTimestamp(date, time, LONDON);
}

export function railDepartureTimestamp(trip) {
  return railLocalTimestamp(trip.date, trip.departure_time, railStationTimeZone(trip, 'departure'));
}

export function parseRailDatetime(value) {
  if (typeof value !== 'string') return NaN;
  const local = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})(?::(\d{2})(?:\.(\d+))?)?$/.exec(value);
  if (local) return ukRailTimestamp(local[1], local[2]) + Number(local[3] || 0) * 1000;
  return /(?:Z|[+-]\d{2}:?\d{2})$/.test(value) ? Date.parse(value) : NaN;
}

function normalizedRailDatetime(value) {
  const time = parseRailDatetime(value);
  return Number.isFinite(time) ? new Date(time).toISOString() : null;
}

export function railTripKey(trip) {
  return JSON.stringify([
    trip.date, trip.departure_time, trip.departure_station, trip.arrival_station,
    trip.service_name, trip.arrival_time, trip.arrival_day_offset || 0,
  ].map(value => String(value || '').trim()));
}

export function railEnquiryStartsAt(trip) {
  const departure = railDepartureTimestamp(trip);
  return Number.isFinite(departure) ? departure - 240 * MINUTE : null;
}

function railArrivalTimes(trip, result) {
  const departure = railDepartureTimestamp(trip);
  const day = new Date(`${trip.date}T12:00:00Z`);
  const dayOffset = Number(trip.arrival_day_offset || 0);
  day.setUTCDate(day.getUTCDate() + (Number.isFinite(dayOffset) && Math.abs(dayOffset) <= 14 ? dayOffset : 0));
  let arrival = trip.arrival_time
    ? railLocalTimestamp(day.toISOString().slice(0, 10), trip.arrival_time, railStationTimeZone(trip, 'arrival'))
    : departure;
  if (!Number.isFinite(arrival)) arrival = departure;
  if (arrival < departure) arrival += 24 * 60 * MINUTE;
  const expectedArrival = parseRailDatetime(result?.arrival?.time);
  return { planned: arrival, expected: Number.isFinite(expectedArrival) ? expectedArrival : arrival };
}

export function railEnquiryEndsAt(trip, result) {
  const departure = railDepartureTimestamp(trip);
  if (!Number.isFinite(departure)) return null;
  const arrival = railArrivalTimes(trip, result);
  return Math.max(departure, arrival.planned, arrival.expected) + 6 * 60 * MINUTE;
}

export function isRailEnquiryInWindow(trip, result, now = Date.now()) {
  const startsAt = railEnquiryStartsAt(trip);
  const endsAt = railEnquiryEndsAt(trip, result);
  return startsAt != null && endsAt != null && now >= startsAt && now <= endsAt;
}

export function railLookupErrorMessage(error, provider = 'rtt') {
  if (provider === 'transitous') {
    if ([404, 405].includes(error?.status)) return t("即時列車查詢服務尚未載入，請重新啟動網站伺服器。");
    if (error?.status === 401) return t("登入已失效，請重新登入以取得即時列車資料。");
    return t("暫時無法取得 Transitous 即時資料，稍後自動重試。");
  }
  if ([404, 405].includes(error?.status)) return t("RTT 查詢服務尚未載入，請重新啟動網站伺服器。");
  if (error?.status === 401) return t("登入已失效，請重新登入以取得 RTT 即時資料。");
  return t("暫時無法取得 RTT 即時資料，稍後自動重試。");
}

export function nextRailRefreshAt(trip, result, now = Date.now(), profile = null) {
  const departure = railDepartureTimestamp(trip);
  if (!Number.isFinite(departure)) return null;
  const startsAt = railEnquiryStartsAt(trip);
  if (now < startsAt) return startsAt;
  if (result?.status === 'outside_history' || result?.arrival?.actual || now > railEnquiryEndsAt(trip, result)) return null;
  if (!result?.checkedAt || Date.parse(result.checkedAt) < startsAt) return now;
  const checked = Date.parse(result.checkedAt);
  const schedule = normalizeRailRefreshProfile(profile);
  const parsedDeparture = parseRailDatetime(result.departure?.time);
  const expectedDeparture = Number.isFinite(parsedDeparture) ? parsedDeparture : departure;
  const departed = result.departure?.actual || now >= expectedDeparture;
  // Before departure, segments follow the planned time and the last one lasts
  // until the (possibly delayed) departure; afterwards they follow arrival.
  const anchor = departed ? railArrivalTimes(trip, result).expected : departure;
  const breaks = (departed ? schedule.arrival_breaks : schedule.departure_breaks).map(offset => anchor + offset * MINUTE);
  const intervals = departed ? schedule.arrival_intervals : schedule.departure_intervals;
  const index = breaks.findIndex(at => now < at);
  const segment = index < 0 ? intervals.length - 1 : index;
  const end = index < 0 ? (departed ? Infinity : Math.max(departure, expectedDeparture)) : breaks[index];
  const retryAt = Number(result.retryAt) || 0;
  const next = Math.max(checked + intervals[segment] * MINUTE, retryAt);
  return Math.min(next, Math.max(end, retryAt));
}

export function normalizeRailStation(value) {
  return String(value || '').normalize('NFKD').replace(/[’']/g, '').replace(/&/g, 'and')
    .toLowerCase().replace(/\b(railway station|rail station|station)\b/g, '').replace(/[^a-z0-9]/g, '');
}

function expandRailAbbreviations(value) {
  return String(value || '').replace(/\bintl\b\.?|\bint'l\b/gi, 'International').replace(/\bpkwy\b/gi, 'Parkway')
    .replace(/\bjn\b|\bjct\b/gi, 'Junction').replace(/\brd\b/gi, 'Road').replace(/\bstn\b/gi, '');
}

// Station names from timetables (e.g. "London St Pancras Intl") often differ
// from RTT's ("St Pancras International"). Each tier compares both sides in
// the same looser form, used only when the stricter tiers find nothing.
const railNameTiers = [
  value => normalizeRailStation(value),
  value => normalizeRailStation(expandRailAbbreviations(value)),
  value => normalizeRailStation(expandRailAbbreviations(value)).replace(/^london(?=.)/, '').replace(/(?<=.)international$/, ''),
];

export function resolveRailStation(value, locations) {
  const input = String(value || '').trim();
  const code = input.match(/(?:^|[([])([A-Z0-9]{3,7})(?:$|[)\]])/i)?.[1]?.toUpperCase();
  const station = input.replace(/\s*[(\[][A-Z]{3}[)\]]\s*$/i, '');
  const aliases = { londoneuston: 'EUS', londonpaddington: 'PAD', londonwaterloo: 'WAT', londonvictoria: 'VIC', londonkingscross: 'KGX', londonstpancras: 'STP', londonstpancrasinternational: 'STP', londonmarylebone: 'MYB', londonliverpoolstreet: 'LST', londonfenchurchstreet: 'FST', londoncharingcross: 'CHX', londoncannonstreet: 'CST', edinburghwaverley: 'EDB' };
  const gbLocations = locations.filter(location => location.namespace === 'gb-nr');
  for (const [tier, form] of railNameTiers.entries()) {
    const name = form(station);
    const matches = gbLocations.filter(location => (
      (tier === 0 && code && [location.shortCode, location.longCode].includes(code))
      || (name && form(location.description) === name)
      || (aliases[name] && location.shortCode === aliases[name])
    ));
    if (!matches.length) continue;
    // Ungrouped RTT data also includes platform groups and bus/auxiliary TIPLOCs
    // with the station's name. Prefer the public station CRS when available.
    const publicStops = matches.filter(location => location.shortCode);
    const codes = [...new Set((publicStops.length ? publicStops : matches)
      .map(location => location.shortCode || location.longCode).filter(Boolean))];
    return codes.length === 1 ? codes[0] : null;
  }
  return null;
}

export function railServiceCandidates(services, trip) {
  const departure = ukRailTimestamp(trip.date, trip.departure_time);
  const candidates = (services || []).filter(service => {
    const meta = service.scheduleMetadata || {};
    const scheduled = service.temporalData?.departure?.scheduleAdvertised;
    return meta.namespace === 'gb-nr' && meta.modeType === 'TRAIN' && meta.inPassengerService === true
      && !excludedServices.test(meta.operator?.name || '')
      && Math.abs(parseRailDatetime(scheduled) - departure) < MINUTE;
  });
  if (candidates.length <= 1) return candidates;
  const name = normalizeRailStation(trip.service_name);
  const specific = candidates.filter(service => {
    const meta = service.scheduleMetadata;
    const operator = normalizeRailStation(meta.operator?.name);
    return (operator.length >= 4 && name.includes(operator))
      || name === normalizeRailStation(meta.operator?.code)
      || name === normalizeRailStation(meta.trainReportingIdentity)
      || name === normalizeRailStation(meta.identity);
  });
  return specific.length ? specific : candidates;
}

function atStation(location, code) {
  return [...(location?.shortCodes || []), ...(location?.longCodes || [])].includes(code);
}

function railEvent(location, activity) {
  const temporal = location?.temporalData || {};
  const event = temporal[activity] || {};
  const platform = location?.locationMetadata?.platform || {};
  const actual = normalizedRailDatetime(event.realtimeActual);
  const time = actual || normalizedRailDatetime(event.realtimeForecast) || normalizedRailDatetime(event.realtimeEstimate);
  const scheduled = normalizedRailDatetime(event.scheduleAdvertised);
  return {
    scheduled, time, actual: Boolean(actual),
    delayMinutes: time && scheduled ? (Date.parse(time) - Date.parse(scheduled)) / MINUTE : null,
    platform: platform.actual ?? platform.forecast ?? platform.planned ?? null,
    platformConfirmed: platform.actual != null,
    cancelled: event.isCancelled === true || ['CANCELLED', 'DIVERTED'].includes(temporal.displayAs),
  };
}

export function readRailService(payload, trip, departureCode, arrivalCode) {
  const service = payload?.service;
  const locations = service?.locations || [];
  const meta = service?.scheduleMetadata || {};
  if (meta.namespace !== 'gb-nr' || meta.modeType !== 'TRAIN' || meta.inPassengerService !== true
    || excludedServices.test(meta.operator?.name || '')) return null;
  const departureTime = ukRailTimestamp(trip.date, trip.departure_time);
  const depIndex = locations.findIndex(item => atStation(item.location, departureCode)
    && item.temporalData?.scheduledCallType !== 'ADVERTISED_SET_DOWN'
    && Math.abs(parseRailDatetime(item.temporalData?.departure?.scheduleAdvertised) - departureTime) < MINUTE);
  const arrival = locations.slice(depIndex + 1).find(item => atStation(item.location, arrivalCode)
    && item.temporalData?.arrival?.scheduleAdvertised
    && item.temporalData?.scheduledCallType !== 'OPERATIONAL_ONLY'
    && item.temporalData?.scheduledCallType !== 'ADVERTISED_PICK_UP');
  if (depIndex < 0 || !arrival) return null;
  const departure = locations[depIndex];
  const index = departure.locationMetadata?.allocationIndex;
  const allocations = service.allocationData || [];
  const allocation = allocations.find(item => item.allocationIndex === index)
    || (allocations.length === 1 ? allocations[0] : null);
  const vehicleModel = allocation?.leadingClass
    ? `Class ${allocation.leadingClass}`
    : allocation?.knowYourTrainData?.stockBranding || departure.locationMetadata?.stockBranding || null;
  return {
    status: 'matched', serviceId: meta.uniqueIdentity, operator: meta.operator?.name || '',
    departure: railEvent(departure, 'departure'), arrival: railEvent(arrival, 'arrival'), vehicleModel,
  };
}

export function formatRailTime(time, zone = LONDON) {
  if (!time || !Number.isFinite(Date.parse(time))) return t("等待即時資料");
  try { return zonedParts(Date.parse(time), zone ?? LONDON).time; } catch { return zonedParts(Date.parse(time), LONDON).time; }
}

export function railTimeDayLabel(time, plannedDate, zone = LONDON) {
  if (!time || !Number.isFinite(Date.parse(time))) return '';
  let date;
  try { date = zonedParts(Date.parse(time), zone ?? LONDON).date; } catch { date = zonedParts(Date.parse(time), LONDON).date; }
  const days = Math.round((Date.parse(`${date}T12:00:00Z`) - Date.parse(`${plannedDate}T12:00:00Z`)) / 86_400_000);
  return days ? t("（{0}{1} 日）", { 0: days > 0 ? '+' : '', 1: days }) : '';
}
