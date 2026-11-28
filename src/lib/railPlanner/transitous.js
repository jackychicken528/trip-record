import { londonTerminusName } from './eurailStations.js';
import { assessPassCoverage, countryCodeAt, countryNameForCode, isRailMode, timeZoneAt } from './passCoverage.js';

// Route search through Transitous (a public MOTIS instance). Itineraries are
// converted into the Eurail journey shape the rest of the planner already
// understands: station-local wall-clock timestamps with a trailing Z,
// TRAIN_TRAVEL service legs and STATION_CHANGE/PLATFORM_CHANGE transfers.

export const TRANSITOUS_API_URL = 'https://api.transitous.org';
export const TRANSITOUS_RELAY_PATH = '/api/trip-record/routing/transit';
export const TRANSITOUS_SOURCES_URL = 'https://transitous.org/sources/';

// Grouped like the transit mode toggles of the MOTIS web interface.
export const TRANSIT_MODE_OPTIONS = [
    { id: 'highspeed', label: '高速列車', modes: ['HIGHSPEED_RAIL'], group: 'rail' },
    { id: 'long-distance', label: '長途列車', modes: ['LONG_DISTANCE'], group: 'rail' },
    { id: 'night', label: '夜車', modes: ['NIGHT_RAIL'], group: 'rail' },
    { id: 'regional', label: '區域列車', modes: ['REGIONAL_RAIL'], group: 'rail' },
    { id: 'suburban', label: '市郊列車', modes: ['SUBURBAN'], group: 'rail' },
    { id: 'subway', label: '地鐵', modes: ['SUBWAY'], group: 'city' },
    { id: 'tram', label: '電車／輕軌', modes: ['TRAM'], group: 'city' },
    { id: 'bus', label: '巴士', modes: ['BUS'], group: 'city' },
    { id: 'coach', label: '長途巴士', modes: ['COACH'], group: 'other' },
    { id: 'ferry', label: '渡輪', modes: ['FERRY'], group: 'other' },
    { id: 'cable', label: '纜車／登山鐵路', modes: ['FUNICULAR', 'AERIAL_LIFT'], group: 'other' },
    { id: 'airplane', label: '航班', modes: ['AIRPLANE'], group: 'other' },
    { id: 'other', label: '其他', modes: ['OTHER'], group: 'other' },
];
export const RAIL_MODE_IDS = TRANSIT_MODE_OPTIONS.filter((option) => option.group === 'rail').map((option) => option.id);
export const DEFAULT_TRANSIT_MODE_IDS = [...RAIL_MODE_IDS, 'subway', 'tram'];
export const TRANSIT_MODE_PRESETS = [
    { id: 'rail', label: '僅鐵路', modes: RAIL_MODE_IDS },
    { id: 'rail-city', label: '鐵路＋市內交通', modes: [...RAIL_MODE_IDS, 'subway', 'tram', 'bus'] },
    { id: 'all', label: '全部', modes: TRANSIT_MODE_OPTIONS.map((option) => option.id) },
];
// Transitous gives most stations a 2–3 min transfer; 4× lands near real changes at large London stations.
export const TRANSFER_PACE_OPTIONS = [
    { id: 'fast', label: '快', factor: 2 },
    { id: 'normal', label: '標準', factor: 4 },
    { id: 'slow', label: '慢', factor: 6 },
];
export const DEFAULT_TRANSFER_TIME_FACTOR = 4;
export const DEFAULT_ROUTING_OPTIONS = {
    wheelchair: false,
    requireBikeTransport: false,
    noCompulsoryReservation: false,
    additionalTransferTime: 0,
    transferTimeFactor: DEFAULT_TRANSFER_TIME_FACTOR,
};

export function normalizedTransitModeIds(ids) {
    if (!Array.isArray(ids))
        return [...DEFAULT_TRANSIT_MODE_IDS];
    const known = TRANSIT_MODE_OPTIONS.map((option) => option.id).filter((id) => ids.includes(id));
    return known.length ? known : [...DEFAULT_TRANSIT_MODE_IDS];
}
export function transitModesParam(ids) {
    return normalizedTransitModeIds(ids)
        .flatMap((id) => TRANSIT_MODE_OPTIONS.find((option) => option.id === id).modes)
        .join(',');
}
export function normalizedRoutingOptions(options) {
    const additional = Number(options?.additionalTransferTime);
    const factor = Number(options?.transferTimeFactor);
    return {
        wheelchair: Boolean(options?.wheelchair),
        requireBikeTransport: Boolean(options?.requireBikeTransport),
        noCompulsoryReservation: Boolean(options?.noCompulsoryReservation),
        additionalTransferTime: Number.isFinite(additional) ? Math.min(60, Math.max(0, Math.round(additional))) : 0,
        // MOTIS multiplies each station's own transfer time by this factor.
        transferTimeFactor: TRANSFER_PACE_OPTIONS.some((option) => option.factor === factor) ? factor : DEFAULT_TRANSFER_TIME_FACTOR,
    };
}

const STREET_MODES = new Set(['WALK', 'BIKE', 'RENTAL', 'CAR', 'CAR_PARKING', 'CAR_DROPOFF', 'HGV', 'DEBUG_BUS_ROUTE', 'DEBUG_RAILWAY_ROUTE', 'DEBUG_FERRY_ROUTE']);
const MODE_SERVICE_TYPES = {
    SUBWAY: 'Metro', METRO: 'Metro', TRAM: 'Tram', BUS: 'Bus', COACH: 'Coach', FERRY: 'Ferry',
    FUNICULAR: 'Funicular', AERIAL_LIFT: 'Cable car', AREAL_LIFT: 'Cable car', CABLE_CAR: 'Cable car',
    AIRPLANE: 'Flight', ODM: 'On-demand', RIDE_SHARING: 'Ride sharing', FLEX: 'On-demand', OTHER: 'Transit',
};
export function isTransitousLeg(leg) {
    return leg?._source === 'transitous';
}
export function legTransitMode(leg) {
    return leg?.transport?.mode ?? null;
}
export function isCityTransitLeg(leg) {
    const mode = legTransitMode(leg);
    return leg?.type === 'TRAIN_TRAVEL' && Boolean(mode) && !isRailMode(mode);
}

function pad(value) {
    return String(value).padStart(2, '0');
}
const zoneFormatters = new Map();
function zoneParts(instant, zone) {
    if (!zoneFormatters.has(zone)) {
        zoneFormatters.set(zone, new Intl.DateTimeFormat('en-CA', {
            timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit',
            hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
        }));
    }
    const parts = Object.fromEntries(zoneFormatters.get(zone).formatToParts(instant).map((part) => [part.type, part.value]));
    return parts;
}
function validZone(zone) {
    if (!zone)
        return null;
    try {
        zoneParts(new Date(0), zone);
        return zone;
    }
    catch {
        return null;
    }
}
// MOTIS answers in UTC; the planner works in each station's wall-clock time.
export function utcToStationWallClock(value, zone) {
    const instant = new Date(value);
    if (!Number.isFinite(instant.getTime()))
        return null;
    const safeZone = validZone(zone) ?? 'UTC';
    const parts = zoneParts(instant, safeZone);
    return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:00.000Z`;
}
function wallClockUtcValue(value) {
    const match = String(value).match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
    return match ? Date.UTC(+match[1], +match[2] - 1, +match[3], +match[4], +match[5]) : NaN;
}
function zoneOffsetMinutes(instant, zone) {
    const parts = zoneParts(new Date(instant), zone);
    return (Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second) - instant) / 60000;
}
// Converts a station-local wall clock (trailing Z ignored) to an ISO instant.
export function stationWallClockToUtc(value, zone) {
    const local = wallClockUtcValue(value);
    if (!Number.isFinite(local))
        return null;
    const safeZone = validZone(zone) ?? 'UTC';
    let instant = local - zoneOffsetMinutes(local, safeZone) * 60000;
    // A second pass settles instants next to a daylight-saving change.
    instant = local - zoneOffsetMinutes(instant, safeZone) * 60000;
    return new Date(instant).toISOString();
}
function clockOf(wallClock) {
    const match = wallClock?.match(/T(\d{2}):(\d{2})/);
    return match ? { hours: Number(match[1]), minutes: Number(match[2]) } : undefined;
}
function minutesBetween(first, second) {
    const start = Date.parse(first);
    const end = Date.parse(second);
    return Number.isFinite(start) && Number.isFinite(end) ? Math.round((end - start) / 60000) : 0;
}
function duration(total) {
    const minutes = Math.max(0, total);
    return { hours: Math.floor(minutes / 60), minutes: minutes % 60 };
}
function placeCoordinates(place) {
    return typeof place?.lat === 'number' && typeof place?.lon === 'number' ? { lat: place.lat, lon: place.lon } : undefined;
}
function placeZone(place) {
    // The agency zone in GTFS is not always the stop's own zone, so prefer the
    // coordinates when they resolve.
    return timeZoneAt(placeCoordinates(place)) ?? validZone(place?.tz) ?? 'UTC';
}
function placeTime(place, kind) {
    const scheduled = kind === 'departure' ? place?.scheduledDeparture : place?.scheduledArrival;
    return scheduled ?? place?.[kind] ?? null;
}
function placeName(place) {
    return londonTerminusName(place?.name, placeCoordinates(place)) ?? place?.name ?? '';
}
function legPoint(place, instant) {
    const geocoordinates = placeCoordinates(place);
    const zone = placeZone(place);
    const dateTimeInISO = utcToStationWallClock(instant, zone);
    const track = place?.scheduledTrack ?? place?.track;
    return {
        station: placeName(place),
        country: countryNameForCode(countryCodeAt(geocoordinates)),
        id: place?.stopId ?? '',
        ...(geocoordinates ? { geocoordinates } : {}),
        dateTimeInISO,
        time: clockOf(dateTimeInISO),
        timeZone: zone,
        provider: 'transitous',
        ...(track ? { platform: track } : {}),
    };
}
function stopFromPlace(place) {
    const arrival = placeTime(place, 'arrival');
    const departure = placeTime(place, 'departure');
    const zone = placeZone(place);
    return {
        station: placeName(place),
        country: countryNameForCode(countryCodeAt(placeCoordinates(place))),
        stationId: place.stopId,
        ...(arrival ? { arrTime: clockOf(utcToStationWallClock(arrival, zone)) } : {}),
        ...(departure ? { depTime: clockOf(utcToStationWallClock(departure, zone)) } : {}),
    };
}
// "ICE 593" → ICE / 593, "TGV INOUI 7032" → TGV INOUI / 7032, "S3" → S / 3.
export function splitServiceName(value) {
    const text = String(value ?? '').trim().replace(/\s+/g, ' ');
    const match = text.match(/^(.*?[A-Za-zÀ-ž])[\s-]*(\d[\dA-Za-z]*)$/);
    return match ? { type: match[1].trim(), number: match[2] } : { type: text, number: '' };
}
function transportForLeg(leg) {
    const mode = leg.mode;
    const label = leg.displayName || leg.tripShortName || leg.routeShortName || '';
    const operatorName = leg.agencyName || undefined;
    const base = {
        mode,
        operatorName,
        operatorCode: leg.agencyId || undefined,
        direction: leg.headsign || leg.tripTo?.name || undefined,
        line: leg.routeShortName || leg.displayName || undefined,
        ...(leg.routeColor ? { color: `#${leg.routeColor.replace(/^#/, '')}` } : {}),
    };
    if (!isRailMode(mode)) {
        const type = MODE_SERVICE_TYPES[mode] ?? 'Transit';
        return { ...base, type, code: label || type, trainNumber: label };
    }
    const { type, number } = splitServiceName(label);
    // Dutch and Belgian feeds also label European Sleeper trains "ES".
    const names = `${operatorName ?? ''} ${leg.routeLongName ?? ''}`;
    const europeanSleeper = /european sleeper/i.test(names);
    const eurostar = !europeanSleeper && (/eurostar/i.test(names) || /^(est|es)$/i.test(type));
    const serviceType = eurostar ? 'Eurostar' : europeanSleeper && /^(est|es)?$/i.test(type) ? 'European Sleeper' : type || 'Train';
    return { ...base, type: serviceType, code: label || serviceType, trainNumber: number || undefined };
}
const MODE_BADGES = {
    SUBWAY: 'METRO', METRO: 'METRO', TRAM: 'TRAM', BUS: 'BUS', COACH: 'COACH', FERRY: 'FERRY', FUNICULAR: 'FUNI',
    AERIAL_LIFT: 'LIFT', AREAL_LIFT: 'LIFT', CABLE_CAR: 'LIFT', AIRPLANE: 'AIR', OTHER: 'PT',
};
const SERVICE_ABBREVIATIONS = {
    intercity: 'IC', eurocity: 'EC', 'intercity express': 'ICE', 'regional express': 'RE', regionalexpress: 'RE',
    regionalbahn: 'RB', regional: 'R', railjet: 'RJ', 'railjet xpress': 'RJX', nightjet: 'NJ', euronight: 'EN',
    frecciarossa: 'FR', frecciargento: 'FA', frecciabianca: 'FB', 'elizabeth line': 'EL', thameslink: 'TL', 's-bahn': 'S',
};
// Short badge text: "ICE", "TGV", "S"; long line names use their initials.
export function serviceBadge(transport) {
    if (MODE_BADGES[transport.mode])
        return MODE_BADGES[transport.mode];
    if (transport.type === 'Eurostar')
        return 'EST';
    const known = SERVICE_ABBREVIATIONS[String(transport.type ?? '').toLowerCase()];
    if (known)
        return known;
    const first = String(transport.type ?? '').split(' ')[0];
    if (/^[A-Z]{1,5}$/.test(first))
        return first;
    const initials = String(transport.type ?? '').split(/\s+/).map((word) => word[0]).join('').toUpperCase().replace(/[^A-Z]/g, '');
    return initials.slice(0, 3) || 'T';
}
function serviceLeg(leg) {
    const start = legPoint(leg.from, leg.scheduledStartTime ?? leg.startTime);
    const end = legPoint(leg.to, leg.scheduledEndTime ?? leg.endTime);
    const transport = transportForLeg(leg);
    const converted = {
        id: ['transitous', leg.tripId ?? leg.displayName ?? leg.mode, start.id, start.dateTimeInISO].join('|'),
        type: 'TRAIN_TRAVEL',
        start,
        end,
        duration: duration(minutesBetween(leg.scheduledStartTime ?? leg.startTime, leg.scheduledEndTime ?? leg.endTime)),
        transport,
        trainType: serviceBadge(transport),
        stops: {
            stops: (leg.intermediateStops ?? []).map(stopFromPlace),
            finalDestination: leg.tripTo?.name ? { station: placeName(leg.tripTo) } : undefined,
        },
        facilities: [],
        _source: 'transitous',
        ...(leg.cancelled ? { _cancelled: true } : {}),
        ...(leg.realTime ? { _realtime: { departure: leg.startTime, arrival: leg.endTime } } : {}),
    };
    const pass = assessPassCoverage(converted, { motisReservation: leg.reservation });
    return {
        ...converted,
        legReservationStatus: pass.reservation,
        _pass: { status: pass.status, reason: pass.reason, ...(pass.country ? { country: pass.country } : {}), source: 'estimate' },
    };
}
function sameStationPlace(from, to) {
    if (from?.stopId && from.stopId === to?.stopId)
        return true;
    if (from?.parentId && from.parentId === (to?.parentId ?? to?.stopId))
        return true;
    if (to?.parentId && to.parentId === from?.stopId)
        return true;
    return false;
}
function transferLeg(leg) {
    const start = legPoint(leg.from, leg.startTime);
    const end = legPoint(leg.to, leg.endTime);
    return {
        id: ['transitous-walk', start.id, end.id, start.dateTimeInISO].join('|'),
        type: sameStationPlace(leg.from, leg.to) ? 'PLATFORM_CHANGE' : 'WALK_STATION_CHANGE',
        start,
        end,
        duration: duration(minutesBetween(leg.startTime, leg.endTime)),
        ...(typeof leg.distance === 'number' ? { distanceMeters: leg.distance } : {}),
        // MOTIS already routes the footpath, so the close-station estimate
        // must not replace it.
        _walkingOptimized: true,
        _source: 'transitous',
    };
}
function isTransitLeg(leg) {
    return Boolean(leg?.tripId) || !STREET_MODES.has(leg?.mode);
}
export function journeyFromTransitousItinerary(itinerary, index = 0) {
    const legs = [...(itinerary?.legs ?? [])];
    // Walks from or to the requested coordinate are station access, not part
    // of the rail itinerary.
    while (legs.length && !isTransitLeg(legs[0]) && legs[0].from?.vertexType !== 'TRANSIT')
        legs.shift();
    while (legs.length && !isTransitLeg(legs.at(-1)) && legs.at(-1).to?.vertexType !== 'TRANSIT')
        legs.pop();
    if (!legs.some(isTransitLeg))
        return null;
    const converted = /** @type {any[]} */ (legs.map((leg) => (isTransitLeg(leg) ? serviceLeg(leg) : transferLeg(leg))));
    if (converted.some((leg) => !leg.start.dateTimeInISO || !leg.end.dateTimeInISO))
        return null;
    const first = legs[0];
    const last = legs.at(-1);
    const departureInstant = isTransitLeg(first) ? first.scheduledStartTime ?? first.startTime : first.startTime;
    const arrivalInstant = isTransitLeg(last) ? last.scheduledEndTime ?? last.endTime : last.endTime;
    const trains = converted.filter((leg) => leg.type === 'TRAIN_TRAVEL');
    const order = { NO_RESERVATION: 0, OPTIONAL: 1, RECOMMENDED: 2, REQUIRED: 3, INVALID: 4 };
    const journeyReservationStatus = trains
        .map((leg) => leg.legReservationStatus ?? 'NO_RESERVATION')
        .sort((a, b) => (order[b] ?? 0) - (order[a] ?? 0))[0] ?? 'NO_RESERVATION';
    return {
        id: `transitous-${itinerary.id ? String(itinerary.id).slice(-24) : index}-${converted[0].start.dateTimeInISO}`,
        departure: converted[0].start.dateTimeInISO,
        arrival: converted.at(-1).end.dateTimeInISO,
        duration: duration(minutesBetween(departureInstant, arrivalInstant)),
        legs: converted,
        journeyReservationStatus,
        price: undefined,
        _source: 'transitous',
    };
}

let relayAvailable = typeof window !== 'undefined';
// Transitous answers bursts of more than about three parallel requests with
// 429, and its 429 carries no CORS header, so a direct browser request then
// fails as "Failed to fetch". Via searches fan out one request per seed, so
// every request waits for one of a few shared slots and retries once
// throttled.
const MAX_PARALLEL_REQUESTS = 2;
const RETRY_DELAYS_MS = [1500, 4000, 8000];
const MAX_RETRY_AFTER_MS = 15_000;
let activeRequests = 0;
const waitingRequests = [];

function abortError() {
    return new DOMException('The operation was aborted.', 'AbortError');
}
function waitFor(ms, signal) {
    return new Promise((resolve, reject) => {
        if (signal?.aborted)
            return reject(abortError());
        const timer = setTimeout(() => {
            signal?.removeEventListener('abort', onAbort);
            resolve(undefined);
        }, ms);
        function onAbort() {
            clearTimeout(timer);
            reject(abortError());
        }
        signal?.addEventListener('abort', onAbort, { once: true });
    });
}
function acquireRequestSlot(signal) {
    if (signal?.aborted)
        return Promise.reject(abortError());
    if (activeRequests < MAX_PARALLEL_REQUESTS) {
        activeRequests += 1;
        return Promise.resolve();
    }
    return new Promise((resolve, reject) => {
        const waiter = {
            start() {
                signal?.removeEventListener('abort', onAbort);
                activeRequests += 1;
                resolve(undefined);
            },
        };
        function onAbort() {
            waitingRequests.splice(waitingRequests.indexOf(waiter), 1);
            reject(abortError());
        }
        signal?.addEventListener('abort', onAbort, { once: true });
        waitingRequests.push(waiter);
    });
}
function releaseRequestSlot() {
    activeRequests -= 1;
    waitingRequests.shift()?.start();
}
function retryAfterMs(response) {
    const value = response.headers.get('retry-after');
    if (!value || !/^\d+$/.test(value))
        return null;
    return Math.min(MAX_RETRY_AFTER_MS, Number(value) * 1000);
}
// Server mode relays through the Trip Record server so requests carry the
// User-Agent required by the Transitous usage policy and share its rate limit.
// Static deployments fall back to the public API, which allows CORS.
async function transitousRequest(endpoint, search, signal, fetchImpl) {
    if (relayAvailable) {
        try {
            const response = await fetchImpl(`${TRANSITOUS_RELAY_PATH}/${endpoint}?${search}`, { signal, headers: { Accept: 'application/json' } });
            const json = /json/i.test(response.headers.get('content-type') ?? '');
            // 401 (no server session, e.g. Supabase mode) and 404/405 (no
            // relay on a static host) mean the public API must be used.
            if (json && ![401, 404, 405].includes(response.status))
                return response;
            relayAvailable = false;
        }
        catch (error) {
            if (error.name === 'AbortError')
                throw error;
            relayAvailable = false;
        }
    }
    const path = endpoint === 'geocode' ? '/api/v1/geocode' : '/api/v5/plan';
    return fetchImpl(`${TRANSITOUS_API_URL}${path}?${search}`, { signal, headers: { Accept: 'application/json' } });
}
/**
 * @param {string} endpoint
 * @param {Record<string, string>} params
 * @param {{ signal?: AbortSignal, fetchImpl?: typeof fetch }} [options]
 * @returns {Promise<Response>}
 */
export async function transitousGet(endpoint, params, { signal, fetchImpl = fetch } = {}) {
    const search = new URLSearchParams(params).toString();
    for (let attempt = 0; ; attempt += 1) {
        const lastAttempt = attempt >= RETRY_DELAYS_MS.length;
        await acquireRequestSlot(signal);
        let response;
        try {
            response = await transitousRequest(endpoint, search, signal, fetchImpl);
        }
        catch (error) {
            if (error.name === 'AbortError')
                throw error;
            // A throttled direct request surfaces as a network TypeError.
            if (lastAttempt)
                throw new Error('暫時無法連接 Transitous，請稍後再試。');
        }
        finally {
            releaseRequestSlot();
        }
        if (response && (response.status !== 429 || lastAttempt))
            return response;
        await waitFor((response && retryAfterMs(response)) ?? RETRY_DELAYS_MS[attempt], signal);
    }
}
async function readJson(response, fallbackMessage) {
    let payload = null;
    try {
        payload = await response.json();
    }
    catch {
        // Reported below with the status code.
    }
    if (!response.ok) {
        const error = /** @type {Error & { status?: number }} */ (new Error(payload?.message || payload?.error || fallbackMessage));
        error.status = response.status;
        throw error;
    }
    return payload;
}

function normalizedName(value) {
    return String(value ?? '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}
function distanceKm(first, second) {
    if (!first || !second)
        return Infinity;
    const radians = (degrees) => degrees * Math.PI / 180;
    const dLat = radians(second.lat - first.lat);
    const dLon = radians(second.lon - first.lon);
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(radians(first.lat)) * Math.cos(radians(second.lat)) * Math.sin(dLon / 2) ** 2;
    return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}
// The geocoder's default area is the town or county that tells namesakes
// apart, such as Penzance in Cornwall and the Penzance bus stop in Concarneau.
function matchArea(match, name) {
    const areas = Array.isArray(match?.areas) ? match.areas : [];
    const area = areas.find((candidate) => candidate?.default) ?? areas.find((candidate) => candidate?.unique);
    const areaName = String(area?.name ?? '').trim();
    return areaName && normalizedName(areaName) !== normalizedName(name) && Number(area?.adminLevel) > 2 ? areaName : '';
}
export function stationFromTransitousMatch(match) {
    const geocoordinates = placeCoordinates(match);
    const code = match.country || countryCodeAt(geocoordinates);
    const country = countryNameForCode(code);
    const modes = Array.isArray(match.modes) ? match.modes : [];
    // Bus stops keep their own names, such as "Paddington Station".
    const name = modes.some(isRailMode) ? placeName(match) : match.name;
    const area = matchArea(match, name);
    return {
        station: country ? `${name} (${country})` : name,
        id: match.id,
        ...(geocoordinates ? { geocoordinates } : {}),
        trainStation: modes.some(isRailMode),
        provider: 'transitous',
        modes,
        ...(area ? { area } : {}),
        ...(validZone(match.tz) ? { timeZone: match.tz } : {}),
    };
}
// Modes a station serves that the selected transit modes leave out entirely.
// MOTIS can still walk to a nearby stop, so this only explains an empty search.
export function stationModesOutsideSelection(station, transitModeIds) {
    const modes = Array.isArray(station?.modes) ? station.modes : [];
    if (station?.provider !== 'transitous' || !modes.length)
        return [];
    const selected = new Set(transitModesParam(transitModeIds).split(','));
    const railSelected = [...selected].some(isRailMode);
    const covered = (mode) => selected.has(mode) || (railSelected && isRailMode(mode)) || (mode === 'METRO' && selected.has('SUBWAY'));
    return modes.some(covered) ? [] : [...new Set(modes)];
}
// Feeds often publish the same station separately; keep the first (best
// ranked) match and merge the modes of nearby namesakes into it. A rail
// station is listed before a same-named stop that only has buses, so the
// row the name first appears on stays the station.
export function transitousStationsFromMatches(matches, limit = 8) {
    const stations = [];
    for (const match of Array.isArray(matches) ? matches : []) {
        if (!match?.id || match.type !== 'STOP' && match.type !== undefined)
            continue;
        const station = stationFromTransitousMatch(match);
        const existing = stations.find((candidate) => normalizedName(candidate._name) === normalizedName(match.name)
            && distanceKm(candidate.geocoordinates, station.geocoordinates) <= 0.4);
        if (existing) {
            existing.modes = [...new Set([...existing.modes, ...station.modes])];
            existing.trainStation = existing.trainStation || station.trainStation;
            continue;
        }
        stations.push({ ...station, _name: match.name });
    }
    const groupStart = (station) => stations.findIndex((candidate) => normalizedName(candidate._name) === normalizedName(station._name));
    const ranked = stations
        .map((station, index) => ({ station, index, group: groupStart(station) }))
        .sort((first, second) => first.group - second.group
        || Number(second.station.trainStation) - Number(first.station.trainStation)
        || first.index - second.index)
        .map(({ station }) => station);
    return ranked.slice(0, limit).map(({ _name, ...station }) => station);
}
/**
 * @param {string} text
 * @param {{ signal?: AbortSignal, fetchImpl?: typeof fetch, language?: string }} [options]
 */
export async function searchTransitousStations(text, { signal, fetchImpl, language } = {}) {
    const params = { text: String(text ?? '').trim().slice(0, 100), type: 'STOP' };
    if (language)
        params.language = language;
    const response = await transitousGet('geocode', params, { signal, fetchImpl });
    return transitousStationsFromMatches(await readJson(response, '車站搜尋失敗，請稍後重試'));
}

const placeCache = new Map();
// Transitous stations are addressed by stop ID; Eurail or saved stations by
// their coordinates (MOTIS walks to every stop around them, so stations that
// several feeds publish separately, such as St Pancras, keep all their trains).
/**
 * @param {any} station
 * @param {{ signal?: AbortSignal, fetchImpl?: typeof fetch }} [options]
 * @returns {Promise<{ place: string, zone: string, coordinates?: boolean }>}
 */
export async function resolveTransitousPlace(station, { signal, fetchImpl } = {}) {
    const coordinates = station?.geocoordinates;
    if (station?.provider === 'transitous' && station.id) {
        return { place: station.id, zone: validZone(station.timeZone) ?? timeZoneAt(coordinates) ?? 'UTC' };
    }
    if (typeof coordinates?.lat === 'number' && typeof coordinates?.lon === 'number') {
        return { place: `${coordinates.lat},${coordinates.lon}`, zone: timeZoneAt(coordinates) ?? 'UTC', coordinates: true };
    }
    const name = String(station?.station ?? '').replace(/\s*\([^()]*\)\s*$/, '').trim();
    if (!name)
        throw new Error('Transitous 找不到車站，請重新選擇車站。');
    if (!placeCache.has(name)) {
        placeCache.set(name, searchTransitousStations(name, { signal, fetchImpl })
            .then((stations) => stations.find((candidate) => candidate.trainStation) ?? stations[0] ?? null)
            .catch((error) => {
            placeCache.delete(name);
            throw error;
        }));
    }
    const match = await placeCache.get(name);
    if (!match)
        throw new Error('Transitous 找不到車站，請重新選擇車站。');
    return resolveTransitousPlace(match, { signal, fetchImpl });
}

const COORDINATE_ACCESS_MINUTES = 15;
// Trains inside the widened window but before the requested time are dropped.
const COORDINATE_ACCESS_EXTRA_TRIPS = 3;
export function transitousPlanParams({ from, to, time, arrival, tripCount, minChangeTime, maxChange, transitModes, routingOptions }) {
    const options = normalizedRoutingOptions(routingOptions);
    const params = {
        fromPlace: from,
        toPlace: to,
        time,
        arriveBy: String(Boolean(arrival)),
        numItineraries: String(Math.max(1, tripCount)),
        timetableView: 'true',
        transitModes: transitModesParam(transitModes),
        minTransferTime: String(Math.max(0, Math.round(minChangeTime ?? 0))),
        detailedLegs: 'false',
        detailedTransfers: 'false',
    };
    if (maxChange !== undefined && maxChange !== null && Number.isFinite(maxChange) && maxChange >= 0)
        params.maxTransfers = String(Math.max(0, Math.round(maxChange)));
    if (options.additionalTransferTime > 0)
        params.additionalTransferTime = String(options.additionalTransferTime);
    params.transferTimeFactor = String(options.transferTimeFactor);
    if (options.wheelchair)
        params.pedestrianProfile = 'WHEELCHAIR';
    if (options.requireBikeTransport)
        params.requireBikeTransport = 'true';
    if (options.noCompulsoryReservation)
        params.noCompulsoryReservation = 'true';
    return params;
}
/**
 * @param {{ origin: any, destination: any, timestamp: string, arrival: boolean, tripCount: number, minChangeTime?: number,
 *   maxChange?: number, transitModes?: string[], routingOptions?: object, signal?: AbortSignal, fetchImpl?: typeof fetch }} query
 */
export async function fetchTransitousItineraries({ origin, destination, timestamp, arrival, tripCount, minChangeTime, maxChange, transitModes, routingOptions, signal, fetchImpl }) {
    const [from, to] = await Promise.all([
        resolveTransitousPlace(origin, { signal, fetchImpl }),
        resolveTransitousPlace(destination, { signal, fetchImpl }),
    ]);
    // From bare coordinates MOTIS first walks to the platform (about six
    // minutes at Reading), so trains leaving just after the requested time
    // were unreachable. The search window opens earlier (or, by arrival,
    // closes later) by that access time; the walk is dropped from the result
    // and the caller keeps only trains on the requested side of the time.
    const access = arrival ? to.coordinates : from.coordinates;
    const requested = stationWallClockToUtc(timestamp, arrival ? to.zone : from.zone);
    const time = access ? new Date(Date.parse(requested) + (arrival ? 1 : -1) * COORDINATE_ACCESS_MINUTES * 60000).toISOString() : requested;
    const params = transitousPlanParams({ from: from.place, to: to.place, time, arrival,
        tripCount: tripCount + (access ? COORDINATE_ACCESS_EXTRA_TRIPS : 0), minChangeTime, maxChange, transitModes, routingOptions });
    const response = await transitousGet('plan', params, { signal, fetchImpl });
    const payload = await readJson(response, '時刻表服務未能完成搜尋，請稍後重試。');
    const itineraries = Array.isArray(payload?.itineraries) ? payload.itineraries : [];
    return {
        params,
        journeys: itineraries.map(journeyFromTransitousItinerary).filter(Boolean),
    };
}
