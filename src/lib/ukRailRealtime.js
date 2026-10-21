import { t } from './i18n.js';
const MINUTE = 60_000;
const railCategories = /^(特急|新快速|急行|普通|準急|特快|快速|市域鐵路|高速鐵路|鐵路|火車|列車|national rail|rail|train)$/i;
const excludedServices = /underground|\btube\b|\bmetro\b|\btram\b|\bdlr\b|地鐵|地下鐵|輕軌|路面電車/i;

export function isUkRailTrip(trip) {
  const uk = value => ['GB', 'UK'].includes(String(value || '').trim().toUpperCase());
  if (!trip || trip.trashed_at || !uk(trip.departure_country) || !uk(trip.arrival_country)) return false;
  if (excludedServices.test(`${trip.category || ''} ${trip.service_name || ''}`)) return false;
  return ['main-rail', 'main-high-speed-rail'].includes(trip.main_category_id)
    || trip._nationalRail === true || railCategories.test(String(trip.category || '').trim());
}

// All RTT requests use the station's wall clock, independent of the browser zone.
export function ukRailTimestamp(date, time) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '') || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time || '')) return NaN;
  const base = Date.parse(`${date}T${time}:00Z`);
  if (!Number.isFinite(base) || new Date(base).toISOString().slice(0, 10) !== date) return NaN;
  const formatter = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  });
  for (const candidate of [base - 60 * MINUTE, base]) {
    const parts = Object.fromEntries(formatter.formatToParts(candidate).map(p => [p.type, p.value]));
    if (`${parts.year}-${parts.month}-${parts.day}` === date && `${parts.hour}:${parts.minute}` === time) return candidate;
  }
  return NaN; // A non-existent clock time during the spring DST change.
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
  const departure = ukRailTimestamp(trip.date, trip.departure_time);
  return Number.isFinite(departure) ? departure - 240 * MINUTE : null;
}

function railArrivalTimes(trip, result) {
  const departure = ukRailTimestamp(trip.date, trip.departure_time);
  const day = new Date(`${trip.date}T12:00:00Z`);
  const dayOffset = Number(trip.arrival_day_offset || 0);
  day.setUTCDate(day.getUTCDate() + (Number.isFinite(dayOffset) && Math.abs(dayOffset) <= 14 ? dayOffset : 0));
  let arrival = ukRailTimestamp(day.toISOString().slice(0, 10), trip.arrival_time || trip.departure_time);
  if (!Number.isFinite(arrival)) arrival = departure;
  if (arrival < departure) arrival += 24 * 60 * MINUTE;
  const expectedArrival = parseRailDatetime(result?.arrival?.time);
  return { planned: arrival, expected: Number.isFinite(expectedArrival) ? expectedArrival : arrival };
}

export function railEnquiryEndsAt(trip, result) {
  const departure = ukRailTimestamp(trip.date, trip.departure_time);
  if (!Number.isFinite(departure)) return null;
  const arrival = railArrivalTimes(trip, result);
  return Math.max(departure, arrival.planned, arrival.expected) + 6 * 60 * MINUTE;
}

export function isRailEnquiryInWindow(trip, result, now = Date.now()) {
  const startsAt = railEnquiryStartsAt(trip);
  const endsAt = railEnquiryEndsAt(trip, result);
  return startsAt != null && endsAt != null && now >= startsAt && now <= endsAt;
}

export function railLookupErrorMessage(error) {
  if ([404, 405].includes(error?.status)) return t("RTT 查詢服務尚未載入，請重新啟動網站伺服器。");
  if (error?.status === 401) return t("登入已失效，請重新登入以取得 RTT 即時資料。");
  return t("暫時無法取得 RTT 即時資料，稍後自動重試。");
}

export function nextRailRefreshAt(trip, result, now = Date.now()) {
  const departure = ukRailTimestamp(trip.date, trip.departure_time);
  if (!Number.isFinite(departure)) return null;
  const startsAt = railEnquiryStartsAt(trip);
  if (now < startsAt) return startsAt;
  if (result?.status === 'outside_history' || result?.arrival?.actual || now > railEnquiryEndsAt(trip, result)) return null;
  if (!result?.checkedAt || Date.parse(result.checkedAt) < startsAt) return now;
  const checked = Date.parse(result.checkedAt);
  if (now < departure - 120 * MINUTE) return departure - 120 * MINUTE;
  const expectedDeparture = parseRailDatetime(result.departure?.time);
  const departed = result.departure?.actual || now >= (Number.isFinite(expectedDeparture) ? expectedDeparture : departure);
  const minuteBoundary = (departed ? railArrivalTimes(trip, result).expected : departure) - 10 * MINUTE;
  const interval = now < minuteBoundary ? 10 * MINUTE : MINUTE;
  const next = Math.max(checked + interval, Number(result.retryAt) || 0);
  return now < minuteBoundary ? Math.min(next, Math.max(minuteBoundary, Number(result.retryAt) || 0)) : next;
}

export function normalizeRailStation(value) {
  return String(value || '').normalize('NFKD').replace(/[’']/g, '').replace(/&/g, 'and')
    .toLowerCase().replace(/\b(railway station|rail station|station)\b/g, '').replace(/[^a-z0-9]/g, '');
}

export function resolveRailStation(value, locations) {
  const input = String(value || '').trim();
  const code = input.match(/(?:^|[([])([A-Z0-9]{3,7})(?:$|[)\]])/i)?.[1]?.toUpperCase();
  const name = normalizeRailStation(input.replace(/\s*[(\[][A-Z]{3}[)\]]\s*$/i, ''));
  const aliases = { londoneuston: 'EUS', londonpaddington: 'PAD', londonwaterloo: 'WAT', londonvictoria: 'VIC', londonkingscross: 'KGX', londonstpancras: 'STP', londonstpancrasinternational: 'STP', londonmarylebone: 'MYB', londonliverpoolstreet: 'LST', londonfenchurchstreet: 'FST', londoncharingcross: 'CHX', londoncannonstreet: 'CST', edinburghwaverley: 'EDB' };
  const matches = locations.filter(location => location.namespace === 'gb-nr' && (
    (code && [location.shortCode, location.longCode].includes(code))
    || normalizeRailStation(location.description) === name
    || (aliases[name] && location.shortCode === aliases[name])
  ));
  // Ungrouped RTT data also includes platform groups and bus/auxiliary TIPLOCs
  // with the station's name. Prefer the public station CRS when available.
  const publicStops = matches.filter(location => location.shortCode);
  const codes = [...new Set((publicStops.length ? publicStops : matches)
    .map(location => location.shortCode || location.longCode).filter(Boolean))];
  return codes.length === 1 ? codes[0] : null;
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

export function formatRailTime(time) {
  if (!time || !Number.isFinite(Date.parse(time))) return t("等待即時資料");
  return new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(time));
}

export function railTimeDayLabel(time, plannedDate) {
  if (!time || !Number.isFinite(Date.parse(time))) return '';
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(time)).map(p => [p.type, p.value]));
  const date = `${parts.year}-${parts.month}-${parts.day}`;
  const days = Math.round((Date.parse(`${date}T12:00:00Z`) - Date.parse(`${plannedDate}T12:00:00Z`)) / 86_400_000);
  return days ? t("（{0}{1} 日）", { 0: days > 0 ? '+' : '', 1: days }) : '';
}
