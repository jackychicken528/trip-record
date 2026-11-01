import { t, getLocale } from '../i18n.js';
import { fetchTransitousItineraries, isCityTransitLeg } from './transitous.js';
import { isEurailStation, resolveEurailStation } from './eurailStations.js';
import { API_BASE, FACILITY_LABELS, FARRINGDON, FARRINGDON_MIN_CONNECTION_MINUTES, KINGS_CROSS, LIVERPOOL_STREET, LIVERPOOL_STREET_MIN_CONNECTION_MINUTES, MAX_SEED_TRIP_COUNT, MAX_TIMETABLE_BACKFILL_PAGES, RESERVATION_PROVIDER_URLS, SEAT_AVAILABILITY_API, STATUS_ORDER, ST_PANCRAS, } from './constants.js';
export function normalizedSeedTripCount(value) {
    if (!Number.isFinite(value))
        return 1;
    return Math.min(MAX_SEED_TRIP_COUNT, Math.max(1, Math.round(value)));
}
export function normalizedMaxChange(value) {
    if (value === null || value === undefined || !Number.isFinite(value) || value < 0)
        return undefined;
    return Math.max(0, Math.round(value));
}
export function todayForInput() {
    return new Intl.DateTimeFormat('en-CA', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
    }).format(new Date());
}
export function titleCase(value) {
    if (!value || value !== value.toUpperCase())
        return value;
    return value
        .toLocaleLowerCase('en-GB')
        .replace(/(^|[\s(/.-])([a-zà-ž])/g, (_, lead, letter) => `${lead}${letter.toLocaleUpperCase('en-GB')}`)
        .replace(/\bHbf\b/gi, 'Hbf')
        .replace(/\bIntl\b/gi, 'Intl')
        .replace(/\bSbb\b/gi, 'SBB')
        .replace(/\bTgv\b/gi, 'TGV');
}
export function stationCountry(value) {
    return value.match(/\(([^()]*)\)\s*$/)?.[1] ?? '';
}
export function stationName(value) {
    return titleCase(value.replace(/\s*\([^()]*(?:\([^()]*\)[^()]*)*\)\s*$/, '').trim());
}
const UK_COUNTRIES = new Set([
    'united kingdom',
    'uk',
    'great britain',
    'england',
    'scotland',
    'wales',
    'northern ireland',
]);
function normalizedProviderText(value) {
    return (value ?? '')
        .normalize('NFKD')
        .toLocaleLowerCase('en-GB')
        .replace(/[^\p{L}\p{N}]+/gu, ' ')
        .trim();
}
function isUnitedKingdomPoint(point) {
    return UK_COUNTRIES.has(normalizedProviderText(point.country || stationCountry(point.station)));
}
function isLnerLeg(leg) {
    const code = normalizedProviderText(leg.transport?.operatorCode);
    const name = normalizedProviderText(leg.transport?.operatorName);
    return code.replace(/\s/g, '') === 'lner'
        || name === 'lner'
        || name.includes('london north eastern railway');
}
export function reservationProviderForLeg(leg) {
    if (isUnitedKingdomPoint(leg.start) && isUnitedKingdomPoint(leg.end)) {
        return isLnerLeg(leg) ? 'lner' : 'gwr';
    }
    return 'rail-europe';
}
export function reservationSiteUrlForLeg(leg) {
    return RESERVATION_PROVIDER_URLS[reservationProviderForLeg(leg)];
}
export function isReservationActionable(leg) {
    return leg.type === 'TRAIN_TRAVEL'
        && ['REQUIRED', 'RECOMMENDED', 'OPTIONAL'].includes(leg.legReservationStatus ?? '');
}
export function canCheckSeatAvailability(leg) {
    return leg.type === 'TRAIN_TRAVEL'
        && leg.bookingInformation?.transparency?.checkSeatAvailability === true;
}
function classOffer(offers, reservationClass) {
    const classNumber = reservationClass === 'FIRST_CLASS' ? '1' : '2';
    return offers.find((offer) => offer.class === classNumber);
}
async function fetchSeatAvailability(leg, signal) {
    try {
        const response = await fetch(SEAT_AVAILABILITY_API, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            // Transitous legs carry the matching Eurail leg after enrichment.
            body: JSON.stringify({ leg: leg._eurailLeg ?? leg, currency: 'EUR', noOfTravellers: 1 }),
            signal,
        });
        if (!response.ok)
            throw new Error(`Seat availability request failed with ${response.status}.`);
        const payload = await response.json();
        if (!payload || typeof payload !== 'object' || !Array.isArray(payload.prices)) {
            throw new Error('Seat availability response was malformed.');
        }
        const offers = payload.prices
            .filter((offer) => offer?.class === '1' || offer?.class === '2');
        const firstClass = Boolean(classOffer(offers, 'FIRST_CLASS'));
        const secondClass = Boolean(classOffer(offers, 'SECOND_CLASS'));
        const status = firstClass && secondClass
            ? 'AVAILABLE'
            : firstClass || secondClass
                ? 'PARTIAL'
                : 'SOLD_OUT';
        return {
            availability: {
                status,
                firstClass,
                secondClass,
            },
            offers,
        };
    }
    catch (error) {
        if (error.name === 'AbortError')
            throw error;
        return { availability: { status: 'UNKNOWN' }, offers: [] };
    }
}
function applySeatAvailability(leg, result) {
    const standardClasses = ['FIRST_CLASS', 'SECOND_CLASS'];
    const existingPrices = leg.prices ?? [];
    const updatedPrices = existingPrices.map((price) => {
        if (!standardClasses.includes(price.type))
            return price;
        const offer = classOffer(result.offers, price.type);
        return {
            ...price,
            ...(typeof offer?.amount === 'number' ? { amount: offer.amount } : {}),
            ...(result.availability.status === 'UNKNOWN' ? {} : { isAvailable: Boolean(offer) }),
            isRealPrice: typeof offer?.amount === 'number',
        };
    });
    for (const reservationClass of standardClasses) {
        const offer = classOffer(result.offers, reservationClass);
        if (offer
            && typeof offer.amount === 'number'
            && !updatedPrices.some((price) => price.type === reservationClass)) {
            updatedPrices.push({
                type: reservationClass,
                amount: offer.amount,
                isAvailable: true,
                isRealPrice: true,
            });
        }
    }
    return {
        ...leg,
        prices: updatedPrices.length ? updatedPrices : leg.prices,
        reservationAvailability: result.availability,
    };
}
/** Runs the same public, per-leg enquiry as Eurail's availability button. */
export async function checkSeatAvailabilityForLeg(leg, signal) {
    if (!canCheckSeatAvailability(leg))
        return leg;
    return applySeatAvailability(leg, await fetchSeatAvailability(leg, signal));
}
export function withUpdatedSeatAvailability(journey, legIndex, checkedLeg) {
    if (journey.legs[legIndex]?.type !== 'TRAIN_TRAVEL')
        return journey;
    const legs = journey.legs.map((leg, index) => index === legIndex ? checkedLeg : leg);
    const requiredSecondClassPrices = legs
        .filter((leg) => leg.type === 'TRAIN_TRAVEL' && leg.legReservationStatus === 'REQUIRED')
        .map((leg) => leg.prices?.find((price) => price.type === 'SECOND_CLASS')?.amount);
    const price = requiredSecondClassPrices.length
        && requiredSecondClassPrices.every((amount) => typeof amount === 'number')
        ? requiredSecondClassPrices.reduce((sum, amount) => sum + amount, 0)
        : journey.price;
    return { ...journey, legs, price };
}
export function stationLocationIdentity(value) {
    return value
        .toLocaleLowerCase('en-GB')
        .replace(/\b(?:international|intl)\b/g, '')
        .replace(/[^\p{L}\p{N}]+/gu, ' ')
        .trim();
}
export function sameStationLocation(first, second) {
    if (first.id && second.id && first.id === second.id)
        return true;
    const firstName = stationLocationIdentity(stationName(first.station));
    const secondName = stationLocationIdentity(stationName(second.station));
    if (!firstName || firstName !== secondName)
        return false;
    const firstCountry = stationLocationIdentity(first.country ?? stationCountry(first.station));
    const secondCountry = stationLocationIdentity(second.country ?? stationCountry(second.station));
    if (firstCountry && secondCountry && firstCountry !== secondCountry)
        return false;
    const distance = haversineDistance(first.geocoordinates, second.geocoordinates);
    return distance === null || distance <= 0.25;
}
export const SELF_TRANSFER = 'SELF_TRANSFER';
// A via with a resume station ends one rail section there; the traveller makes
// their own way to the resume station, where the next rail section starts.
export function viaResumeStation(via) {
    return via?.resumeStation?.id && !sameStationLocation(via, via.resumeStation) ? via.resumeStation : null;
}
export function onwardStationAfterVia(via) {
    return viaResumeStation(via) ?? via;
}
export function compactRouteVias(origin, destination, vias) {
    const compacted = [];
    let previous = origin;
    for (const via of vias) {
        if (sameStationLocation(previous, via) && !viaResumeStation(via))
            continue;
        compacted.push(via);
        previous = onwardStationAfterVia(via);
    }
    while (compacted.length && sameStationLocation(compacted.at(-1), destination) && !viaResumeStation(compacted.at(-1))) {
        compacted.pop();
    }
    return compacted;
}
export function selfTransferLeg(previousPart, nextPart, via) {
    const start = previousPart.legs.at(-1).end;
    const end = nextPart.legs[0].start;
    const minutes = Math.max(0, wallClockMinutes(end.dateTimeInISO) - wallClockMinutes(start.dateTimeInISO));
    return {
        id: `self-transfer-${start.id}-${end.id}-${start.dateTimeInISO}`,
        type: SELF_TRANSFER,
        start: { ...start },
        end: { ...end },
        duration: durationFromMinutes(minutes),
        _selfTransfer: validDepartureTime(via.departureTime)
            ? { departureTime: via.departureTime }
            : { minutes: normalizedStopoverMinutes(via.stopoverMinutes ?? 0) },
    };
}
function partsWithSelfTransfers(parts, vias) {
    const result = [parts[0]];
    for (let index = 1; index < parts.length; index += 1) {
        const via = vias[index - 1];
        if (viaResumeStation(via)) {
            const gap = journeyFromLegs([selfTransferLeg(parts[index - 1], parts[index], via)], `self-transfer-part-${index}`);
            if (gap)
                result.push(gap);
        }
        result.push(parts[index]);
    }
    return result;
}
// Re-times each self-arranged gap to its neighbouring legs and rejects a
// journey whose rebuilt sections no longer leave the requested gap time.
export function retimeSelfTransfers(journey, minChangeTime = 0) {
    const legs = journey.legs.map((leg) => leg);
    for (let index = 0; index < legs.length; index += 1) {
        const leg = legs[index];
        if (leg.type !== SELF_TRANSFER)
            continue;
        const previous = legs[index - 1];
        const next = legs[index + 1];
        if (!previous || !next)
            return null;
        const plan = leg._selfTransfer ?? {};
        const ready = onwardTimestampAtVia(previous.end.dateTimeInISO, { departureTime: plan.departureTime, stopoverMinutes: plan.minutes }, minChangeTime);
        if (wallClockMinutes(next.start.dateTimeInISO) < wallClockMinutes(ready))
            return null;
        legs[index] = {
            ...leg,
            start: { ...leg.start, dateTimeInISO: previous.end.dateTimeInISO, time: previous.end.time },
            end: { ...leg.end, dateTimeInISO: next.start.dateTimeInISO, time: next.start.time },
            duration: durationFromMinutes(wallClockMinutes(next.start.dateTimeInISO) - wallClockMinutes(previous.end.dateTimeInISO)),
        };
    }
    return { ...journey, legs };
}
// Index ranges of the rail sections separated by self-arranged gaps.
export function selfTransferSections(journey) {
    const sections = [];
    let start = 0;
    journey.legs.forEach((leg, index) => {
        if (leg.type !== SELF_TRANSFER)
            return;
        sections.push({ start, end: index });
        start = index + 1;
    });
    sections.push({ start, end: journey.legs.length });
    return sections;
}
export function cleanDirection(value) {
    return stationName(value ?? '').replace(/^To\s+/i, '');
}
export function timeOnly(value) {
    return value?.match(/T(\d{2}:\d{2})/)?.[1] ?? '—';
}
export function dateOnly(value) {
    return value?.match(/^(\d{4}-\d{2}-\d{2})T/)?.[1] ?? '';
}
export function formatDuration(duration) {
    if (!duration)
        return '—';
    const hours = duration.hours ? `${duration.hours}h ` : '';
    return `${hours}${duration.minutes}m`;
}
export function formatMoney(value) {
    if (typeof value !== 'number' || Number.isNaN(value))
        return null;
    return new Intl.NumberFormat('en', {
        style: 'currency',
        currency: 'EUR',
        minimumFractionDigits: 2,
    }).format(value);
}
export function toApiTimestamp(date, time) {
    return `${date}T${time}:00.000Z`;
}
export function normalizeApiTimestamp(value) {
    const match = value.match(/^(\d{4}-\d{2}-\d{2})T([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?(?:\.\d{1,3})?Z?$/);
    if (!match)
        return value;
    return `${match[1]}T${match[2]}:${match[3]}:${match[4] ?? '00'}.000Z`;
}
export function normalizedStopoverMinutes(value) {
    if (!Number.isFinite(value))
        return 0;
    return Math.max(0, Math.round(value));
}
export function validDepartureTime(value) {
    return Boolean(value && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value));
}
export function validWallClockDateTime(value) {
    if (!/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d$/.test(value))
        return false;
    const date = new Date(`${value}:00.000Z`);
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 16) === value;
}
export function wallClockMinutes(value) {
    const match = value.match(/(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?/);
    if (!match)
        return 0;
    return Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), Number(match[4]), Number(match[5]), Number(match[6] ?? 0)) / 60000;
}
export function dateOffsetFromSearchDate(value, searchDate) {
    const valueDate = dateOnly(value);
    if (!valueDate || !searchDate || !/^\d{4}-\d{2}-\d{2}$/.test(searchDate))
        return 0;
    return Math.round((wallClockMinutes(`${valueDate}T00:00:00`) - wallClockMinutes(`${searchDate}T00:00:00`)) / (24 * 60));
}
export function shiftWallClock(value, minutes) {
    const shifted = new Date((wallClockMinutes(value) + minutes) * 60000);
    return shifted.toISOString().replace(/\.000Z$/, '.000Z');
}
export function departureTimestampAtOrAfter(reference, departureTime) {
    const date = reference.match(/^(\d{4}-\d{2}-\d{2})T/)?.[1];
    if (!date || !validDepartureTime(departureTime))
        return reference;
    const candidate = toApiTimestamp(date, departureTime);
    return wallClockMinutes(candidate) < wallClockMinutes(reference)
        ? shiftWallClock(candidate, 24 * 60)
        : candidate;
}
export function onwardTimestampAtVia(arrival, via, minChangeTime) {
    const readyAt = shiftWallClock(arrival, Math.max(0, minChangeTime));
    if (validDepartureTime(via.departureTime)) {
        return departureTimestampAtOrAfter(readyAt, via.departureTime);
    }
    return shiftWallClock(readyAt, normalizedStopoverMinutes(via.stopoverMinutes ?? 0));
}
export function previousArrivalTimestampAtVia(nextDeparture, via, minChangeTime) {
    const stopoverMinutes = validDepartureTime(via.departureTime)
        ? 0
        : normalizedStopoverMinutes(via.stopoverMinutes ?? 0);
    return shiftWallClock(nextDeparture, -(Math.max(0, minChangeTime) + stopoverMinutes));
}
export function durationFromMinutes(total) {
    return { hours: Math.floor(total / 60), minutes: Math.max(0, Math.round(total % 60)) };
}
export function durationInMinutes(duration) {
    return duration ? duration.hours * 60 + duration.minutes : 0;
}
export function dateHeading(date) {
    try {
        return new Intl.DateTimeFormat(getLocale(), {
            weekday: 'long',
            day: 'numeric',
            month: 'long',
            year: 'numeric',
            timeZone: 'UTC',
        }).format(new Date(`${date}T00:00:00Z`));
    }
    catch {
        return date;
    }
}
export function trainLegs(journey) {
    return journey.legs.filter((leg) => leg.type === 'TRAIN_TRAVEL');
}
export function strongestStatus(journeys) {
    return journeys
        .map((journey) => journey.journeyReservationStatus ?? 'NO_RESERVATION')
        .sort((a, b) => (STATUS_ORDER[b] ?? 0) - (STATUS_ORDER[a] ?? 0))[0] ?? 'NO_RESERVATION';
}
export function uniqueDebugSources(sources) {
    const seen = new Set();
    return sources.filter((source) => {
        const key = `${source.requestId}:${source.tripIndex}`;
        if (seen.has(key))
            return false;
        seen.add(key);
        return true;
    });
}
export function journeyDebugSources(journeys) {
    return uniqueDebugSources(journeys.flatMap((journey) => journey._debugSources ?? []));
}
export function journeysWithoutDebugLineage(candidates, selected) {
    const selectedSources = new Set(journeyDebugSources(selected)
        .map((source) => `${source.requestId}:${source.tripIndex}`));
    return candidates.filter((journey) => !(journey._debugSources ?? [])
        .some((source) => selectedSources.has(`${source.requestId}:${source.tripIndex}`)));
}
export function withDebugSource(journey, source) {
    const sources = uniqueDebugSources([...(journey._debugSources ?? []), source]);
    return {
        ...journey,
        _debugSources: sources,
        legs: journey.legs.map((leg) => ({
            ...leg,
            _debugSources: uniqueDebugSources([...(leg._debugSources ?? []), source]),
        })),
    };
}
export function composeJourneys(parts) {
    let totalMinutes = parts.reduce((sum, part) => sum + durationInMinutes(part.duration), 0);
    for (let index = 1; index < parts.length; index += 1) {
        const wait = wallClockMinutes(parts[index].departure) - wallClockMinutes(parts[index - 1].arrival);
        totalMinutes += Math.max(0, wait);
    }
    const prices = parts.map((part) => part.price).filter((price) => typeof price === 'number');
    return {
        id: `chained-${parts.map((part) => part.id).join('-')}`,
        departure: parts[0].departure,
        arrival: parts[parts.length - 1].arrival,
        duration: durationFromMinutes(totalMinutes),
        legs: mergeSameTrainContinuations(parts.flatMap((part) => part.legs)),
        journeyReservationStatus: strongestStatus(parts),
        price: prices.length ? prices.reduce((sum, price) => sum + price, 0) : undefined,
        _chained: true,
        _debugSources: journeyDebugSources(parts),
        _appliedLondonOptimization: parts.some((part) => part._appliedLondonOptimization),
        _activeVias: parts.find((part) => part._activeVias)?._activeVias,
    };
}
export function trainLegIdentity(leg) {
    if (leg.type !== 'TRAIN_TRAVEL')
        return null;
    const operator = stationLocationIdentity(leg.transport?.operatorCode ?? leg.transport?.operatorName ?? '');
    const trainNumber = stationLocationIdentity(leg.transport?.trainNumber ?? '');
    if (operator && trainNumber)
        return `${operator}:${trainNumber}`;
    const idParts = leg.id.split('|');
    return idParts.length >= 5 ? idParts.slice(0, -1).join('|') : null;
}
export function sameTrainContinuation(first, second) {
    const firstIdentity = trainLegIdentity(first);
    const secondIdentity = trainLegIdentity(second);
    return Boolean(firstIdentity
        && !first._manualTime
        && !second._manualTime
        && firstIdentity === secondIdentity
        && sameStationLocation(first.end, second.start)
        && wallClockMinutes(first.end.dateTimeInISO) === wallClockMinutes(second.start.dateTimeInISO));
}
export function mergeSameTrainContinuations(legs) {
    const merged = [];
    for (const leg of legs) {
        const previous = merged.at(-1);
        if (!previous || !sameTrainContinuation(previous, leg)) {
            merged.push(leg);
            continue;
        }
        const boundaryStop = {
            station: previous.end.station,
            country: previous.end.country,
            stationId: previous.end.id,
            arrTime: previous.end.time,
            depTime: leg.start.time,
        };
        const stops = [
            ...(previous.stops?.stops ?? []),
            boundaryStop,
            ...(leg.stops?.stops ?? []),
        ].filter((stop, index, candidates) => {
            const prior = candidates[index - 1];
            return !prior || prior.stationId !== stop.stationId || stopTime(prior) !== stopTime(stop);
        });
        const prices = [...(previous.prices ?? []), ...(leg.prices ?? [])]
            .filter((price, index, candidates) => candidates.findIndex((candidate) => (candidate.type === price.type && candidate.amount === price.amount)) === index);
        const reservationStatus = [previous.legReservationStatus, leg.legReservationStatus]
            .filter((status) => Boolean(status))
            .sort((first, second) => (STATUS_ORDER[second] ?? 0) - (STATUS_ORDER[first] ?? 0))[0];
        merged[merged.length - 1] = {
            ...previous,
            id: `${previous.id}+${leg.id}`,
            end: leg.end,
            duration: durationFromMinutes(wallClockMinutes(leg.end.dateTimeInISO) - wallClockMinutes(previous.start.dateTimeInISO)),
            facilities: [...new Set([...(previous.facilities ?? []), ...(leg.facilities ?? [])])],
            prices: prices.length ? prices : undefined,
            legReservationStatus: reservationStatus,
            bookingInformation: previous.bookingInformation ?? leg.bookingInformation,
            stops: {
                stops,
                finalDestination: leg.stops?.finalDestination ?? previous.stops?.finalDestination,
            },
            _debugSources: uniqueDebugSources([
                ...(previous._debugSources ?? []),
                ...(leg._debugSources ?? []),
            ]),
        };
    }
    return merged;
}
export function stationFromPoint(point) {
    if (!point?.id)
        return null;
    return {
        station: point.country ? `${point.station} (${point.country})` : point.station,
        id: point.id,
        geocoordinates: point.geocoordinates,
        trainStation: true,
        ...(point.provider ? { provider: point.provider } : {}),
        ...(point.timeZone ? { timeZone: point.timeZone } : {}),
    };
}
export function journeyFromLegs(legs, id) {
    if (!legs.length)
        return null;
    let totalMinutes = legs.reduce((sum, leg) => sum + durationInMinutes(leg.duration), 0);
    for (let index = 1; index < legs.length; index += 1) {
        const wait = wallClockMinutes(legs[index].start.dateTimeInISO) - wallClockMinutes(legs[index - 1].end.dateTimeInISO);
        totalMinutes += Math.max(0, wait);
    }
    const statuses = legs
        .filter((leg) => leg.type === 'TRAIN_TRAVEL')
        .map((leg) => leg.legReservationStatus ?? 'NO_RESERVATION');
    const journeyReservationStatus = statuses
        .sort((first, second) => (STATUS_ORDER[second] ?? 0) - (STATUS_ORDER[first] ?? 0))[0]
        ?? 'NO_RESERVATION';
    const requiredPrices = legs
        .filter((leg) => leg.type === 'TRAIN_TRAVEL' && leg.legReservationStatus === 'REQUIRED')
        .map((leg) => leg.prices?.find((price) => price.type === 'SECOND_CLASS')?.amount);
    const price = requiredPrices.length && requiredPrices.every((value) => typeof value === 'number')
        ? requiredPrices.reduce((sum, value) => sum + value, 0)
        : undefined;
    const debugSources = uniqueDebugSources(legs.flatMap((leg) => leg._debugSources ?? []));
    return {
        id,
        departure: legs[0].start.dateTimeInISO,
        arrival: legs.at(-1).end.dateTimeInISO,
        duration: durationFromMinutes(totalMinutes),
        legs,
        journeyReservationStatus,
        price,
        _chained: true,
        _debugSources: debugSources,
    };
}
// Every timetable request in the planner goes through here. Transitous (MOTIS)
// is the default source; `source: 'eurail'` keeps the Eurail timetable.
export async function fetchNativeTimetable(query) {
    return query.source === 'eurail' ? fetchEurailTimetable(query) : fetchTransitousTimetable(query);
}
function boundaryJourneys(journeys, requestTimestamp, arrival, requestedTripCount) {
    const boundaryMinutes = wallClockMinutes(requestTimestamp);
    const eligible = journeys.filter((journey) => (arrival
        ? wallClockMinutes(journey.arrival) <= boundaryMinutes
        : wallClockMinutes(journey.departure) >= boundaryMinutes));
    const ordered = [...eligible].sort((first, second) => (arrival
        ? first.arrival.localeCompare(second.arrival)
        : first.departure.localeCompare(second.departure)));
    return arrival ? ordered.slice(-requestedTripCount) : ordered.slice(0, requestedTripCount);
}
export async function fetchTransitousTimetable({ origin, destination, timestamp, arrival, minChangeTime, maxChange, tripsNumber = 1, transitModes, routingOptions, reason, signal, debug, }) {
    const requestedTripCount = normalizedSeedTripCount(tripsNumber);
    const requestTimestamp = normalizeApiTimestamp(timestamp);
    const requestId = debug?.start({
        origin: origin.station,
        destination: destination.station,
        timestamp: requestTimestamp,
        arrival,
        reason: reason ?? 'Search Transitous for route options.',
    });
    try {
        const { journeys } = await fetchTransitousItineraries({
            origin, destination, timestamp: requestTimestamp, arrival, tripCount: requestedTripCount,
            minChangeTime, maxChange, transitModes, routingOptions, signal,
        });
        const selected = boundaryJourneys(journeys, requestTimestamp, arrival, requestedTripCount);
        const traced = requestId === undefined
            ? selected
            : selected.map((journey, tripIndex) => withDebugSource(journey, { requestId, tripIndex }));
        if (requestId !== undefined) {
            debug.finish(requestId, 'complete', 200, {
                journeys: traced,
                tripAssessments: traced.map(() => ({
                    decision: 'needs-optimization',
                    reasons: ['Returned by Transitous and waiting for route checks.'],
                    finalTripNumbers: [],
                })),
            });
        }
        return traced;
    }
    catch (error) {
        if (requestId !== undefined)
            debug.finish(requestId, error.name === 'AbortError' ? 'aborted' : 'error', error.status, { errorMessage: error.message });
        throw error;
    }
}
export async function fetchEurailTimetable({ origin: requestedOrigin, destination: requestedDestination, timestamp, arrival, minChangeTime, maxChange, tripsNumber = 1, reason, signal, debug, }) {
    const requestedTripCount = normalizedSeedTripCount(tripsNumber);
    const requestTimestamp = normalizeApiTimestamp(timestamp);
    // Only Transitous stations need a lookup; Eurail stations go straight out.
    const [origin, destination] = isEurailStation(requestedOrigin) && isEurailStation(requestedDestination)
        ? [requestedOrigin, requestedDestination]
        : await Promise.all([
            resolveEurailStation(requestedOrigin, { signal }),
            resolveEurailStation(requestedDestination, { signal }),
        ]);
    if (!origin || !destination)
        throw new Error(t("Eurail 時刻表找不到所選車站，請改用 Transitous 或重新選擇車站。"));
    const params = new URLSearchParams({
        origin: origin.id,
        destination: destination.id,
        timestamp: requestTimestamp,
        tripsNumber: String(requestedTripCount),
        arrival: String(arrival),
        currency: 'EUR',
        travellers: '1',
        includeStops: 'true',
        minChangeTime: String(minChangeTime),
    });
    if (maxChange !== undefined && Number.isFinite(maxChange) && maxChange >= 0) {
        params.set('maxChange', String(Math.max(0, Math.round(maxChange))));
    }
    const url = `${API_BASE}/timetable?${params.toString()}`;
    const requestId = debug?.start({
        origin: origin.station,
        destination: destination.station,
        timestamp: requestTimestamp,
        arrival,
        reason: reason ?? 'Search the Eurail timetable for route options.',
    });
    let response;
    let requestFinished = false;
    const finishRequest = (status, statusCode, result) => {
        if (requestId === undefined || requestFinished)
            return;
        requestFinished = true;
        debug?.finish(requestId, status, statusCode, result);
    };
    try {
        response = await fetch(url, { signal });
        const payload = (await response.json());
        if (!response.ok || !Array.isArray(payload)) {
            const message = Array.isArray(payload) ? '' : payload.resultMessage;
            finishRequest('http-error', response.status, { errorMessage: message });
            throw new Error(message || t("時刻表服務未能完成搜尋，請稍後重試。"));
        }
        const selectedPayload = boundaryJourneys(payload, requestTimestamp, arrival, requestedTripCount);
        const tracedPayload = requestId === undefined
            ? selectedPayload
            : selectedPayload.map((journey, tripIndex) => withDebugSource(journey, { requestId, tripIndex }));
        finishRequest('complete', response.status, {
            journeys: tracedPayload,
            tripAssessments: tracedPayload.map(() => ({
                decision: 'needs-optimization',
                reasons: ['Returned by Eurail and waiting for route checks.'],
                finalTripNumbers: [],
            })),
        });
        return tracedPayload;
    }
    catch (error) {
        finishRequest(error.name === 'AbortError' ? 'aborted' : 'error', response?.status, { errorMessage: error.message });
        throw error;
    }
}
export async function fetchChainedTimetable(query) {
    const points = [query.origin, ...query.vias, query.destination];
    const segmentCount = points.length - 1;
    const segmentReason = (segmentIndex) => `${query.reason ?? 'Build the ordered-via route'} Segment ${segmentIndex + 1} of ${segmentCount}.`;
    // Each branch after the first request continues through every via.
    let segmentsDone = 0;
    let segmentsTotal = 1;
    const segmentFinished = () => {
        segmentsDone += 1;
        query.onSegment?.(segmentsDone, segmentsTotal);
    };
    const startBranches = (branchCount) => {
        segmentsTotal = 1 + (branchCount * (segmentCount - 1));
        segmentFinished();
    };
    if (!query.arrival) {
        const firstParts = await fetchNativeTimetable({
            ...query,
            destination: points[1],
            vias: [],
            reason: segmentReason(0),
        });
        startBranches(firstParts.length);
        const combinations = await Promise.all(firstParts.map(async (firstPart) => {
            const parts = [firstPart];
            for (let index = 1; index < points.length - 1; index += 1) {
                const via = query.vias[index - 1];
                const threshold = onwardTimestampAtVia(parts[parts.length - 1].arrival, via, query.minChangeTime);
                const candidates = await fetchNativeTimetable({
                    ...query,
                    origin: onwardStationAfterVia(points[index]),
                    destination: points[index + 1],
                    vias: [],
                    timestamp: threshold,
                    arrival: false,
                    tripsNumber: 1,
                    reason: segmentReason(index),
                });
                segmentFinished();
                const next = [...candidates].sort((a, b) => a.departure.localeCompare(b.departure))[0];
                query.debug?.assess(candidates.filter((candidate) => candidate !== next), 'rejected', 'Rejected by chained routing because an earlier feasible onward departure was selected for this branch.');
                if (next) {
                    query.debug?.assess([next], 'needs-optimization', 'Selected as the earliest onward segment for a chained-route branch.');
                }
                if (!next)
                    return null;
                parts.push(next);
            }
            return composeJourneys(partsWithSelfTransfers(parts, query.vias));
        }));
        return combinations.filter((journey) => Boolean(journey));
    }
    const lastIndex = points.length - 1;
    const finalParts = await fetchNativeTimetable({
        ...query,
        origin: lastIndex - 1 === 0 ? points[0] : onwardStationAfterVia(points[lastIndex - 1]),
        destination: points[lastIndex],
        vias: [],
        reason: segmentReason(lastIndex - 1),
    });
    startBranches(finalParts.length);
    const combinations = await Promise.all(finalParts.map(async (finalPart) => {
        const parts = [finalPart];
        for (let index = lastIndex - 2; index >= 0; index -= 1) {
            const via = query.vias[index];
            const threshold = previousArrivalTimestampAtVia(parts[0].departure, via, query.minChangeTime);
            const candidates = await fetchNativeTimetable({
                ...query,
                origin: index === 0 ? points[0] : onwardStationAfterVia(points[index]),
                destination: points[index + 1],
                vias: [],
                timestamp: threshold,
                arrival: true,
                tripsNumber: 1,
                reason: segmentReason(index),
            });
            segmentFinished();
            const previous = [...candidates].sort((a, b) => a.arrival.localeCompare(b.arrival)).at(-1);
            query.debug?.assess(candidates.filter((candidate) => candidate !== previous), 'rejected', 'Rejected by chained routing because a later feasible previous arrival was selected for this branch.');
            if (previous) {
                query.debug?.assess([previous], 'needs-optimization', 'Selected as the latest previous segment for a chained-route branch.');
            }
            if (!previous)
                return null;
            parts.unshift(previous);
        }
        return composeJourneys(partsWithSelfTransfers(parts, query.vias));
    }));
    return combinations.filter((journey) => Boolean(journey));
}
export async function fetchJourneySet(query) {
    const normalizedQuery = {
        ...query,
        vias: compactRouteVias(query.origin, query.destination, query.vias),
    };
    if (sameStationLocation(normalizedQuery.origin, normalizedQuery.destination)
        && normalizedQuery.vias.length === 0) {
        throw new Error(t("出發站與到達站相同，請選擇不同車站或加入途經站。"));
    }
    const journeys = normalizedQuery.vias.length > 0
        || sameStationLocation(normalizedQuery.origin, normalizedQuery.destination)
        ? await fetchChainedTimetable(normalizedQuery)
        : await fetchNativeTimetable(normalizedQuery);
    const seen = new Set();
    const duplicates = [];
    const uniqueJourneys = journeys.filter((journey) => {
        const key = journeyScheduleKey(journey);
        if (seen.has(key)) {
            duplicates.push(journey);
            return false;
        }
        seen.add(key);
        return true;
    });
    normalizedQuery.debug?.assess(duplicates, 'rejected', 'Rejected as a duplicate of another timetable journey.');
    return uniqueJourneys;
}
export function isLondonStation(value) {
    const name = (value ?? '').toLocaleLowerCase('en-GB');
    return [
        'london', 'paddington', 'st pancras', 'kings cross', "king's cross", 'euston',
        'victoria', 'liverpool street', 'waterloo', 'fenchurch street', 'marylebone',
        'blackfriars', 'charing cross', 'london bridge', 'farringdon',
    ].some((terminal) => name.includes(terminal));
}
export function needsPublicTransport(leg) {
    // Eurail marks local transport as PUBLIC_TRANSPORT transfers; Transitous
    // returns the metro, tram or bus itself.
    if (!leg.type.includes('PUBLIC_TRANSPORT') && !isCityTransitLeg(leg))
        return false;
    const distance = haversineDistance(leg.start.geocoordinates, leg.end.geocoordinates);
    return distance === null || distance >= 1;
}
export function londonPublicTransferEntries(journey) {
    return journey.legs.flatMap((leg, index) => (needsPublicTransport(leg)
        && (isLondonStation(leg.start?.station) || isLondonStation(leg.end?.station))
        ? [{ leg, index }]
        : []));
}
export function londonPublicTransfers(journey) {
    return londonPublicTransferEntries(journey).length;
}
export function londonStationNameMatches(value, patterns) {
    const name = stationLocationIdentity(stationName(value ?? ''));
    return patterns.some((pattern) => name.includes(pattern));
}
export function transferTouchesStPancrasOrKingsCross(leg) {
    return [leg.start.station, leg.end.station].some((station) => londonStationNameMatches(station, [
        'st pancras', 'kings cross', 'king s cross', 'king cross', 'kingcross',
    ]));
}
export function transferTouchesLiverpoolStreet(leg) {
    return [leg.start.station, leg.end.station]
        .some((station) => londonStationNameMatches(station, ['liverpool street']));
}
export function londonOptimizationForJourney(journey) {
    const transfers = londonPublicTransferEntries(journey);
    const stPancrasTransfer = transfers.find(({ leg }) => transferTouchesStPancrasOrKingsCross(leg));
    if (stPancrasTransfer) {
        return {
            hub: FARRINGDON,
            transferIndex: stPancrasTransfer.index,
            minimumConnectionMinutes: FARRINGDON_MIN_CONNECTION_MINUTES,
        };
    }
    const liverpoolStreetTransfer = transfers.find(({ leg }) => transferTouchesLiverpoolStreet(leg));
    if (liverpoolStreetTransfer) {
        return {
            hub: LIVERPOOL_STREET,
            transferIndex: liverpoolStreetTransfer.index,
            minimumConnectionMinutes: LIVERPOOL_STREET_MIN_CONNECTION_MINUTES,
        };
    }
    const fallbackTransfer = transfers[0];
    return fallbackTransfer ? {
        hub: FARRINGDON,
        transferIndex: fallbackTransfer.index,
        minimumConnectionMinutes: FARRINGDON_MIN_CONNECTION_MINUTES,
    } : null;
}
export function journeyKey(journey) {
    return `${journey.departure}-${journey.arrival}-${journey.legs.map((leg) => leg.id).join('|')}`;
}
export function journeyAtSearchEdge(journeys, arrival) {
    const ordered = [...journeys].sort((first, second) => (arrival
        ? first.arrival.localeCompare(second.arrival)
        : first.departure.localeCompare(second.departure)));
    return arrival ? ordered[0] : ordered.at(-1);
}
export function nextJourneySearchBoundary(journeys, arrival) {
    const edge = journeyAtSearchEdge(journeys, arrival);
    if (!edge)
        return null;
    return arrival
        ? shiftWallClock(edge.arrival, -1)
        : shiftWallClock(edge.departure, 1);
}
export async function backfillJourneys(query, initialJourneys, includeJourney, targetCount = 5) {
    const initialIncluded = initialJourneys.filter(includeJourney);
    const included = [...initialIncluded];
    const seen = new Set(initialJourneys.map(journeyScheduleKey));
    const usedBoundaries = new Set();
    let page = initialJourneys;
    // A bounded boundary walk prevents a sparse timetable from causing an endless search.
    for (let pageNumber = 0; included.length < targetCount && pageNumber < MAX_TIMETABLE_BACKFILL_PAGES; pageNumber += 1) {
        const boundary = nextJourneySearchBoundary(page, query.arrival);
        if (!boundary)
            break;
        if (usedBoundaries.has(boundary))
            break;
        usedBoundaries.add(boundary);
        let nextPage;
        try {
            nextPage = await fetchJourneySet({
                ...query,
                timestamp: boundary,
            });
        }
        catch (error) {
            if (error.name === 'AbortError')
                throw error;
            break;
        }
        const repeated = [];
        const unseen = nextPage.filter((journey) => {
            const key = journeyScheduleKey(journey);
            if (seen.has(key)) {
                repeated.push(journey);
                return false;
            }
            seen.add(key);
            return true;
        });
        query.debug?.assess(repeated, 'rejected', 'Rejected because the same journey was already seen on an earlier timetable page.');
        if (!unseen.length)
            break;
        const eligible = unseen.filter(includeJourney);
        query.debug?.assess(unseen.filter((journey) => !eligible.includes(journey)), 'rejected', 'Rejected because it did not satisfy the eligibility filter that triggered this backfill request.');
        query.debug?.assess(eligible, 'needs-optimization', 'Accepted by the backfill eligibility filter and retained for final route checks.');
        included.push(...eligible);
        page = unseen;
        // Earlier arrive-by pages only depart earlier still.
        if (query.arrival && query.earliestDeparture
            && unseen.every((journey) => wallClockMinutes(journey.departure) < wallClockMinutes(query.earliestDeparture)))
            break;
    }
    return {
        journeys: included,
        added: Math.min(Math.max(0, targetCount - initialIncluded.length), Math.max(0, included.length - initialIncluded.length)),
    };
}
export async function findMatchingJourneys(query, includeJourney, compare, targetCount) {
    const firstPage = await fetchJourneySet(query);
    let matches = firstPage.filter(includeJourney);
    if (matches.length < targetCount) {
        const backfilled = await backfillJourneys(query, firstPage, includeJourney, targetCount);
        matches = backfilled.journeys;
    }
    const seenTrains = new Set();
    return [...matches]
        .sort(compare)
        .filter((journey) => {
        const train = trainLegs(journey)[0];
        const key = train?.id || journeyKey(journey);
        if (seenTrains.has(key))
            return false;
        seenTrains.add(key);
        return true;
    })
        .slice(0, targetCount);
}
export async function findMatchingJourney(query, includeJourney, compare) {
    return (await findMatchingJourneys(query, includeJourney, compare, 1))[0] ?? null;
}
export function stationPositionInJourney(journey, stationId) {
    for (let index = 0; index < journey.legs.length; index += 1) {
        const leg = journey.legs[index];
        if (leg.start.id === stationId)
            return index;
        const stops = leg.stops?.stops ?? [];
        const stopIndex = stops.findIndex((stop) => stop.stationId === stationId);
        if (stopIndex >= 0)
            return index + ((stopIndex + 1) / (stops.length + 1)) * 0.4;
        if (leg.end.id === stationId)
            return index + 0.5;
    }
    return -1;
}
export function journeyVisitsStationsInOrder(journey, stations) {
    let previousPosition = -1;
    return stations.every((station) => {
        const position = stationPositionInJourney(journey, station.id);
        if (position <= previousPosition)
            return false;
        previousPosition = position;
        return true;
    });
}
export function routeViasBetween(journey, vias, afterPosition, beforePosition, originId, destinationId) {
    return vias.filter((station) => {
        if (station.id === originId || station.id === destinationId)
            return false;
        const position = stationPositionInJourney(journey, station.id);
        return position > afterPosition && position < beforePosition;
    });
}
export function anchorContextStart(journey, trainIndex) {
    let index = trainIndex;
    while (index > 0) {
        const previous = journey.legs[index - 1];
        if (!['CHKI', 'PLATFORM_CHANGE'].includes(previous.type))
            break;
        if (previous.end.id !== journey.legs[trainIndex].start.id)
            break;
        index -= 1;
    }
    return index;
}
export function approachTransferBefore(journey, contextStart, destinationId) {
    const candidate = journey.legs[contextStart - 1];
    return candidate?.type.includes('STATION_CHANGE') && candidate.end.id === destinationId
        ? candidate
        : null;
}
export function adjacentPublicTransport(journey, trainIndex, side) {
    const train = journey.legs[trainIndex];
    if (!train)
        return null;
    const transferLeg = (leg) => Boolean(leg && (leg.type.includes('PUBLIC_TRANSPORT')
        || leg.type.includes('STATION_CHANGE')
        || leg.type === 'PLATFORM_CHANGE'));
    let startIndex;
    let endIndex;
    if (side === 'before') {
        endIndex = anchorContextStart(journey, trainIndex) - 1;
        if (!transferLeg(journey.legs[endIndex]))
            return null;
        startIndex = endIndex;
        while (transferLeg(journey.legs[startIndex - 1]))
            startIndex -= 1;
    }
    else {
        startIndex = trainIndex + 1;
        if (!transferLeg(journey.legs[startIndex]))
            return null;
        endIndex = startIndex;
        while (transferLeg(journey.legs[endIndex + 1]))
            endIndex += 1;
    }
    const legs = journey.legs.slice(startIndex, endIndex + 1);
    if (!legs.length || !legs.some((leg) => leg.type.includes('PUBLIC_TRANSPORT')))
        return null;
    const touching = side === 'before'
        ? sameStationLocation(legs.at(-1).end, train.start)
        : sameStationLocation(train.end, legs[0].start);
    return touching ? { legs, startIndex, endIndex } : null;
}
export function journeyHasRailEdgeAtStation(journey, station, edge) {
    const travelLegs = journey.legs.filter((leg) => (leg.type === 'TRAIN_TRAVEL' || leg.type.includes('PUBLIC_TRANSPORT')));
    const leg = edge === 'departure' ? travelLegs[0] : travelLegs.at(-1);
    return Boolean(leg?.type === 'TRAIN_TRAVEL'
        && sameStationLocation(edge === 'departure' ? leg.start : leg.end, station));
}
export function insertAutomaticLondonHub(vias, hub, journey, requestedTransferIndex) {
    const automaticHub = { ...hub };
    if (!journey || !vias.length)
        return [...vias, automaticHub];
    const transferIndex = requestedTransferIndex ?? journey.legs.findIndex((leg) => (needsPublicTransport(leg)
        && (isLondonStation(leg.start?.station) || isLondonStation(leg.end?.station))));
    if (transferIndex < 0)
        return [...vias, automaticHub];
    const positionOf = (station) => journey.legs.findIndex((leg) => (leg.start?.id === station.id
        || leg.end?.id === station.id
        || leg.stops?.stops?.some((stop) => stop.stationId === station.id)));
    const before = vias.filter((station) => {
        const position = positionOf(station);
        return position >= 0 && position <= transferIndex;
    });
    const after = vias.filter((station) => !before.some((candidate) => candidate.id === station.id));
    return [...before, automaticHub, ...after];
}
export function haversineDistance(first, second) {
    if (!first || !second)
        return null;
    const radius = 6371;
    const radians = (degrees) => degrees * Math.PI / 180;
    const dLat = radians(second.lat - first.lat);
    const dLon = radians(second.lon - first.lon);
    const lat1 = radians(first.lat);
    const lat2 = radians(second.lat);
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
    return radius * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}
export function closeTransferEstimate(leg, enabled) {
    if (!enabled || !leg.type.includes('STATION_CHANGE'))
        return null;
    const distance = haversineDistance(leg.start.geocoordinates, leg.end.geocoordinates);
    if (distance === null || distance >= 1)
        return null;
    return {
        distance,
        minutes: Math.max(4, Math.ceil((distance / 4.5) * 60) + 3),
    };
}
export function isEurostar(leg) {
    const label = [leg.transport?.type, leg.transport?.operatorName, leg.transport?.code, leg.trainType]
        .filter(Boolean)
        .join(' ')
        .toLocaleLowerCase('en-GB');
    return leg.type === 'TRAIN_TRAVEL' && !label.includes('european sleeper')
        && (label.includes('eurostar') || /(^|\s)es(\s|\d|$)/i.test(label));
}
export function stPancrasEurostarIndex(journey) {
    const eurostarIndex = journey.legs.findIndex(isEurostar);
    const start = journey.legs[eurostarIndex]?.start;
    // Transitous names the Eurostar platforms "St-Pancras-International".
    return eurostarIndex >= 0
        && (sameStationLocation(start, ST_PANCRAS) || (haversineDistance(start.geocoordinates, ST_PANCRAS.geocoordinates) ?? Infinity) <= 0.5)
        ? eurostarIndex
        : -1;
}
export function alternativeReadyDeadline(journey, minConnection, eurostarMinutes) {
    const train = trainLegs(journey)[0];
    const contextStart = journey.legs[0]?.start.dateTimeInISO ?? journey.departure;
    if (!train || !isEurostar(train))
        return shiftWallClock(contextStart, -minConnection);
    const configuredCheckIn = shiftWallClock(train.start.dateTimeInISO, -eurostarMinutes);
    return wallClockMinutes(configuredCheckIn) < wallClockMinutes(contextStart)
        ? configuredCheckIn
        : contextStart;
}
export function pointTime(value) {
    const match = value.match(/T(\d{2}):(\d{2})/);
    return match ? { hours: Number(match[1]), minutes: Number(match[2]) } : undefined;
}
// When an earlier or later train replaces journey.legs[trainIndex], the
// neighbouring trains in its section stay unless their times clash with it;
// minimum change times are ignored. Transfer legs between them follow the
// replacement without overlapping the kept train. Each side is the legs to
// keep (up to the journey's start or end), or null when it must be searched
// again.
export function keptNeighbourLegs(journey, trainIndex, section, replacement) {
    const legs = journey.legs;
    const departure = replacement.legs[0]?.start.dateTimeInISO ?? replacement.departure;
    const arrival = replacement.legs.at(-1)?.end.dateTimeInISO ?? replacement.arrival;
    const contextStart = anchorContextStart(journey, trainIndex);
    let previous = contextStart - 1;
    while (previous >= section.start && legs[previous].type !== 'TRAIN_TRAVEL')
        previous -= 1;
    let next = trainIndex + 1;
    while (next < section.end && legs[next].type !== 'TRAIN_TRAVEL')
        next += 1;
    const hasPrevious = previous >= section.start;
    const hasNext = next < section.end;
    const beforeFrom = hasPrevious ? previous + 1 : section.start;
    const afterTo = hasNext ? anchorContextStart(journey, next) : section.end;
    const previousArrival = hasPrevious ? legs[previous].end.dateTimeInISO : null;
    const nextDeparture = hasNext ? legs[afterTo].start.dateTimeInISO : null;
    let before = null;
    if (!previousArrival || wallClockMinutes(previousArrival) <= wallClockMinutes(departure)) {
        let transfers = legs.slice(beforeFrom, contextStart);
        if (transfers.length) {
            const lastEnd = transfers.at(-1).end.dateTimeInISO;
            const earliest = previousArrival
                ? wallClockMinutes(previousArrival) - wallClockMinutes(transfers[0].start.dateTimeInISO)
                : Number.NEGATIVE_INFINITY;
            const shift = Math.min(0, Math.max(wallClockMinutes(departure) - wallClockMinutes(lastEnd), earliest));
            transfers = retimePublicTransportBlock(transfers, shiftWallClock(lastEnd, shift), 'before');
        }
        before = [...legs.slice(0, beforeFrom), ...transfers];
    }
    let after = null;
    if (!nextDeparture || wallClockMinutes(arrival) <= wallClockMinutes(nextDeparture)) {
        let transfers = legs.slice(trainIndex + 1, afterTo);
        if (transfers.length) {
            const firstStart = transfers[0].start.dateTimeInISO;
            const latest = nextDeparture
                ? wallClockMinutes(nextDeparture) - wallClockMinutes(transfers.at(-1).end.dateTimeInISO)
                : Number.POSITIVE_INFINITY;
            const shift = Math.max(0, Math.min(wallClockMinutes(arrival) - wallClockMinutes(firstStart), latest));
            transfers = retimePublicTransportBlock(transfers, shiftWallClock(firstStart, shift), 'after');
        }
        after = [...transfers, ...legs.slice(afterTo)];
    }
    return { before, after };
}
export function retimePublicTransportBlock(legs, anchorTime, side) {
    const edgeTime = side === 'before'
        ? legs.at(-1).end.dateTimeInISO
        : legs[0].start.dateTimeInISO;
    const difference = wallClockMinutes(anchorTime) - wallClockMinutes(edgeTime);
    const shiftMinutes = side === 'before' ? Math.min(0, difference) : Math.max(0, difference);
    if (shiftMinutes === 0)
        return legs;
    return legs.map((leg) => {
        const startTime = shiftWallClock(leg.start.dateTimeInISO, shiftMinutes);
        const endTime = shiftWallClock(leg.end.dateTimeInISO, shiftMinutes);
        return {
            ...leg,
            id: `${leg.id}-retimed-${startTime}`,
            start: { ...leg.start, dateTimeInISO: startTime, time: pointTime(startTime) },
            end: { ...leg.end, dateTimeInISO: endTime, time: pointTime(endTime) },
            _transferRetimed: true,
        };
    });
}
export function withEditedTrainTime(train, endpoint, timestamp) {
    const originalTime = endpoint === 'departure' ? train.start.dateTimeInISO : train.end.dateTimeInISO;
    const changeMinutes = wallClockMinutes(timestamp) - wallClockMinutes(originalTime);
    const originalDuration = train.duration
        ? durationInMinutes(train.duration)
        : wallClockMinutes(train.end.dateTimeInISO) - wallClockMinutes(train.start.dateTimeInISO);
    const start = endpoint === 'departure'
        ? { ...train.start, dateTimeInISO: timestamp, time: pointTime(timestamp) }
        : train.start;
    const end = endpoint === 'arrival'
        ? { ...train.end, dateTimeInISO: timestamp, time: pointTime(timestamp) }
        : train.end;
    return {
        ...train,
        start,
        end,
        duration: durationFromMinutes(originalDuration + (endpoint === 'departure' ? -changeMinutes : changeMinutes)),
        // Intermediate stop times came from the original timetable and no longer describe this edited service.
        stops: train.stops ? { ...train.stops, stops: [] } : undefined,
        // A prior live seat offer belongs to the old timetable time.
        prices: train.prices?.filter((price) => !price.isRealPrice).map((price) => ({
            ...price,
            isAvailable: undefined,
        })),
        reservationAvailability: undefined,
        _manualTime: { ...train._manualTime, [endpoint]: true },
    };
}
export function stationPointForTime(station, timestamp) {
    return {
        station: stationName(station.station),
        country: stationCountry(station.station),
        id: station.id,
        dateTimeInISO: timestamp,
        geocoordinates: station.geocoordinates,
        time: pointTime(timestamp),
    };
}
export function withConfiguredEurostarCheckIn(journey, eurostarMinutes, closeStations) {
    const legs = [...journey.legs];
    const eurostarIndex = legs.findIndex(isEurostar);
    if (eurostarIndex < 0)
        return journey;
    const eurostar = legs[eurostarIndex];
    const configuredStart = shiftWallClock(eurostar.start.dateTimeInISO, -eurostarMinutes);
    const existingIndex = legs.slice(0, eurostarIndex).findLastIndex((leg) => leg.type === 'CHKI');
    const existing = existingIndex >= 0 ? legs[existingIndex] : null;
    const effectiveStart = configuredStart;
    const checkInLeg = {
        ...(existing ?? {}),
        id: existing?.id ? `${existing.id}-configured` : `configured-checkin-${eurostar.id}`,
        type: 'CHKI',
        start: {
            ...(existing?.start ?? eurostar.start),
            dateTimeInISO: effectiveStart,
            time: pointTime(effectiveStart),
        },
        end: {
            ...(existing?.end ?? eurostar.start),
            dateTimeInISO: eurostar.start.dateTimeInISO,
            time: pointTime(eurostar.start.dateTimeInISO),
        },
        duration: durationFromMinutes(wallClockMinutes(eurostar.start.dateTimeInISO) - wallClockMinutes(effectiveStart)),
    };
    const checkInIndex = existingIndex >= 0 ? existingIndex : eurostarIndex;
    if (existingIndex >= 0) {
        legs[existingIndex] = checkInLeg;
    }
    else {
        legs.splice(eurostarIndex, 0, checkInLeg);
    }
    const previous = legs[checkInIndex - 1];
    const closeTransfer = previous ? closeTransferEstimate(previous, closeStations) : null;
    const transferEnd = closeTransfer
        ? shiftWallClock(previous.start.dateTimeInISO, closeTransfer.minutes)
        : effectiveStart;
    if (previous?.type.includes('STATION_CHANGE')
        && wallClockMinutes(previous.start.dateTimeInISO) <= wallClockMinutes(transferEnd)
        && wallClockMinutes(transferEnd) <= wallClockMinutes(effectiveStart)) {
        const transferMinutes = wallClockMinutes(transferEnd) - wallClockMinutes(previous.start.dateTimeInISO);
        legs[checkInIndex - 1] = {
            ...previous,
            end: { ...previous.end, dateTimeInISO: transferEnd, time: pointTime(transferEnd) },
            duration: durationFromMinutes(transferMinutes),
        };
    }
    const configured = journeyFromLegs(legs, `${journey.id || journeyKey(journey)}-checkin`);
    if (!configured)
        return journey;
    configured._appliedLondonOptimization = journey._appliedLondonOptimization;
    configured._activeVias = journey._activeVias;
    return configured;
}
export function approachTransferMinutes(leg, closeStations) {
    const close = closeTransferEstimate(leg, closeStations);
    if (close)
        return close.minutes;
    return Math.max(1, durationInMinutes(leg.duration));
}
export function timedApproachTransfer(prefix, destination, readyAt, template, estimatedMinutes) {
    const actualStart = prefix.legs.at(-1)?.end;
    if (!actualStart)
        return null;
    const needsTransfer = Boolean(template) || !sameStationLocation(actualStart, destination);
    if (!needsTransfer)
        return null;
    const availableMinutes = Math.max(1, wallClockMinutes(readyAt) - wallClockMinutes(prefix.arrival));
    const transferMinutes = Math.max(1, estimatedMinutes ?? (template
        ? durationInMinutes(template.duration)
        : Math.min(5, availableMinutes)));
    const transferEnd = shiftWallClock(prefix.arrival, transferMinutes);
    const walkingOptimized = Boolean(template?._walkingOptimized
        || (template && closeTransferEstimate(template, true)));
    return {
        ...(template ?? {}),
        id: `adjusted-transfer-${prefix.id}-${destination.id}`,
        type: template?.type ?? 'STATION_CHANGE',
        start: { ...actualStart, dateTimeInISO: prefix.arrival, time: pointTime(prefix.arrival) },
        end: { ...destination, dateTimeInISO: transferEnd, time: pointTime(transferEnd) },
        duration: durationFromMinutes(transferMinutes),
        _walkingOptimized: walkingOptimized,
    };
}
export function journeyLegScheduleType(leg) {
    if (leg.type === 'TRAIN_TRAVEL' || leg.type === 'CHKI')
        return leg.type;
    if (leg._walkingOptimized
        || (leg.type.includes('STATION_CHANGE') && closeTransferEstimate(leg, true)))
        return 'WALK';
    if (leg.type.includes('PUBLIC_TRANSPORT'))
        return 'PUBLIC_TRANSPORT';
    if (leg.type.includes('STATION_CHANGE'))
        return 'STATION_CHANGE';
    return leg.type;
}
export function journeyScheduleKey(journey) {
    return JSON.stringify({
        departure: journey.departure,
        arrival: journey.arrival,
        duration: journey.duration,
        price: journey.price ?? null,
        reservation: journey.journeyReservationStatus ?? null,
        // Platform-change rows are deliberately hidden by JourneyCard. Transfer
        // API subtypes and their unused payload fields must not make two rendered
        // walks or connections appear as separate itinerary choices.
        legs: journey.legs
            .filter((leg) => leg.type !== 'PLATFORM_CHANGE')
            .map((leg) => {
            const scheduleLeg = {
                type: journeyLegScheduleType(leg),
                start: {
                    station: stationLocationIdentity(leg.start.station),
                    country: stationLocationIdentity(leg.start.country ?? ''),
                    dateTime: leg.start.dateTimeInISO,
                },
                end: {
                    station: stationLocationIdentity(leg.end.station),
                    country: stationLocationIdentity(leg.end.country ?? ''),
                    dateTime: leg.end.dateTimeInISO,
                },
                duration: leg.duration ?? null,
                transferRetimed: Boolean(leg._transferRetimed),
            };
            if (leg.type !== 'TRAIN_TRAVEL')
                return scheduleLeg;
            const warning = leg.bookingInformation?.warningLabels?.[0];
            return {
                ...scheduleLeg,
                badge: trainTypeLabel(leg),
                badgeClass: trainBadgeClass(leg),
                name: stationLocationIdentity(trainName(leg)),
                manualTime: Boolean(leg._manualTime),
                operator: stationLocationIdentity(leg.transport?.operatorName ?? leg.transport?.type ?? '列車服務'),
                reservation: leg.legReservationStatus ?? null,
                prices: [...(leg.prices ?? [])]
                    .sort((first, second) => first.type.localeCompare(second.type) || first.amount - second.amount),
                facilities: (leg.facilities ?? [])
                    .map((code) => t(FACILITY_LABELS[code]))
                    .filter(Boolean)
                    .sort(),
                stops: (leg.stops?.stops ?? []).map((stop) => ({
                    station: stationLocationIdentity(stop.station),
                    time: stopTime(stop),
                })),
                booking: {
                    advanceBookingDuration: leg.bookingInformation?.advanceBookingDuration ?? null,
                    carrierUrl: leg.bookingInformation?.carrierUrl ?? null,
                    warning: warning?.title ?? warning?.description ?? null,
                },
            };
        }),
    });
}
export function deduplicateIdenticalJourneys(journeys) {
    const seen = new Set();
    const unique = [];
    const duplicates = [];
    for (const journey of journeys) {
        const key = journeyScheduleKey(journey);
        if (seen.has(key)) {
            duplicates.push(journey);
        }
        else {
            seen.add(key);
            unique.push(journey);
        }
    }
    return { unique, duplicates };
}
export async function rebuildCloseStationChanges({ journey, query, activeVias, closeStations, lockedEurostarDeparture, includeConnection, }) {
    if (!closeStations)
        return journey;
    let rebuilt = journey;
    // A timetable can contain more than one close-station change. Rebuild each
    // suffix once, with a fixed bound so an unusual circular result cannot loop.
    for (let attempt = 0; attempt < 6; attempt += 1) {
        const lockedEurostarIndex = lockedEurostarDeparture
            ? rebuilt.legs.findIndex((leg) => (isEurostar(leg) && leg.start.dateTimeInISO === lockedEurostarDeparture))
            : -1;
        if (lockedEurostarDeparture && lockedEurostarIndex < 0)
            break;
        const changeIndex = rebuilt.legs.findIndex((leg, index) => ((!lockedEurostarDeparture || index > lockedEurostarIndex)
            && !leg._walkingOptimized
            && closeTransferEstimate(leg, true) !== null));
        if (changeIndex < 0)
            break;
        const change = rebuilt.legs[changeIndex];
        const estimate = closeTransferEstimate(change, true);
        if (!estimate)
            break;
        const previousTrainIndex = rebuilt.legs
            .slice(0, changeIndex)
            .findLastIndex((leg) => leg.type === 'TRAIN_TRAVEL');
        const previousTrain = previousTrainIndex >= 0 ? rebuilt.legs[previousTrainIndex] : null;
        const walkStart = previousTrain?.end.dateTimeInISO ?? change.start.dateTimeInISO;
        const walkEnd = shiftWallClock(walkStart, estimate.minutes);
        const walkingLeg = {
            ...change,
            id: `walking-${change.id}-${walkStart}`,
            start: {
                ...change.start,
                dateTimeInISO: walkStart,
                time: pointTime(walkStart),
            },
            end: {
                ...change.end,
                dateTimeInISO: walkEnd,
                time: pointTime(walkEnd),
            },
            duration: durationFromMinutes(estimate.minutes),
            _walkingOptimized: true,
        };
        // Eurail sometimes inserts padding legs between the arriving train and a
        // station change. Walking starts at the actual train arrival, so those
        // padded transfer rows must not remain in front of the retimed walk.
        const prefixEnd = previousTrainIndex >= 0 ? previousTrainIndex + 1 : changeIndex;
        const prefix = rebuilt.legs.slice(0, prefixEnd);
        const originalTail = rebuilt.legs.slice(changeIndex + 1);
        const suffixOrigin = stationFromPoint(change.end);
        let suffix = null;
        if (suffixOrigin && !sameStationLocation(suffixOrigin, query.destination)) {
            const remainingVias = routeViasBetween(rebuilt, activeVias, changeIndex, Number.POSITIVE_INFINITY, suffixOrigin.id, query.destination.id);
            try {
                suffix = await findMatchingJourney({
                    ...query,
                    origin: suffixOrigin,
                    destination: query.destination,
                    vias: remainingVias,
                    timestamp: walkEnd,
                    arrival: false,
                    reason: 'Search the route again after replacing Eurail’s close-station allowance with the calculated walking time.',
                }, (candidate) => includeConnection(candidate)
                    && wallClockMinutes(candidate.departure) >= wallClockMinutes(walkEnd)
                    && (!query.arrival
                        || wallClockMinutes(candidate.arrival) <= wallClockMinutes(query.timestamp)), (first, second) => (wallClockMinutes(first.departure) - wallClockMinutes(second.departure)
                    || wallClockMinutes(first.arrival) - wallClockMinutes(second.arrival)));
            }
            catch (suffixError) {
                if (suffixError.name === 'AbortError')
                    throw suffixError;
            }
        }
        const nextLegs = [
            ...prefix,
            walkingLeg,
            ...(suffix?.legs ?? originalTail),
        ];
        const next = journeyFromLegs(nextLegs, `walking-ready-${rebuilt.id || journeyKey(rebuilt)}-${attempt}`);
        if (!next)
            break;
        next._appliedLondonOptimization = rebuilt._appliedLondonOptimization;
        next._activeVias = rebuilt._activeVias;
        rebuilt = next;
    }
    return rebuilt;
}
export async function prepareCloseStationJourneySet({ journeys, query, activeVias, closeStations, lockedEurostarDeparture, includeConnection, }) {
    const rebuilt = await Promise.all(journeys.map((journey) => rebuildCloseStationChanges({
        journey,
        query,
        activeVias,
        closeStations,
        lockedEurostarDeparture,
        includeConnection,
    })));
    const seen = new Set();
    return rebuilt.filter((journey) => {
        const key = journeyScheduleKey(journey);
        if (seen.has(key))
            return false;
        seen.add(key);
        return true;
    });
}
export function londonEurostarWalkingApproach(journey, eurostarIndex) {
    const eurostar = journey.legs[eurostarIndex];
    const contextStart = anchorContextStart(journey, eurostarIndex);
    const existingTransfer = approachTransferBefore(journey, contextStart, eurostar.start.id ?? '');
    const existingStation = stationFromPoint(existingTransfer?.start);
    const recognizedStation = existingStation && [ST_PANCRAS, KINGS_CROSS]
        .some((station) => sameStationLocation(existingStation, station))
        ? existingStation
        : null;
    const feederStation = recognizedStation ?? ST_PANCRAS;
    const placeholderTime = eurostar.start.dateTimeInISO;
    const transferTemplate = existingTransfer && recognizedStation ? {
        ...existingTransfer,
        _walkingOptimized: true,
    } : {
        id: `locked-eurostar-walk-${journey.id || journeyKey(journey)}-${eurostar.id}`,
        type: 'STATION_CHANGE',
        start: stationPointForTime(feederStation, placeholderTime),
        end: { ...eurostar.start },
        _walkingOptimized: true,
    };
    const estimate = closeTransferEstimate(transferTemplate, true);
    if (!estimate)
        return null;
    return {
        contextStart,
        feederStation,
        transferTemplate: {
            ...transferTemplate,
            duration: durationFromMinutes(estimate.minutes),
        },
        transferMinutes: estimate.minutes,
    };
}
export function initialEurostarNeedsFarringdonFeeder(journey, origin) {
    const eurostarIndex = stPancrasEurostarIndex(journey);
    if (eurostarIndex < 0)
        return false;
    const approach = londonEurostarWalkingApproach(journey, eurostarIndex);
    return Boolean(approach && !sameStationLocation(origin, approach.feederStation));
}
export async function rebuildInitialEurostarViaFarringdon({ journey, query, requestedVias, eurostarMinutes, addFarringdon, includeConnection, }) {
    const normalized = withConfiguredEurostarCheckIn(journey, eurostarMinutes, true);
    const eurostarIndex = stPancrasEurostarIndex(normalized);
    if (eurostarIndex < 0)
        return null;
    const eurostar = normalized.legs[eurostarIndex];
    const approach = londonEurostarWalkingApproach(normalized, eurostarIndex);
    if (!approach || sameStationLocation(query.origin, approach.feederStation))
        return null;
    const checkInStart = shiftWallClock(eurostar.start.dateTimeInISO, -eurostarMinutes);
    const feederDeadline = shiftWallClock(checkInStart, -approach.transferMinutes);
    const earliestDeparture = query.arrival ? undefined : query.timestamp;
    if (earliestDeparture && wallClockMinutes(feederDeadline) <= wallClockMinutes(earliestDeparture))
        return null;
    const requestedPrefixVias = routeViasBetween(normalized, requestedVias, -1, approach.contextStart, query.origin.id, approach.feederStation.id);
    const prefixVias = addFarringdon
        ? insertAutomaticLondonHub(requestedPrefixVias, FARRINGDON, normalized)
        : requestedPrefixVias;
    const activeVias = addFarringdon
        ? insertAutomaticLondonHub(requestedVias, FARRINGDON, normalized)
        : requestedVias;
    const candidates = await fetchJourneySet({
        ...query,
        destination: approach.feederStation,
        vias: prefixVias,
        timestamp: feederDeadline,
        arrival: true,
        minChangeTime: Math.max(query.minChangeTime, FARRINGDON_MIN_CONNECTION_MINUTES),
        tripsNumber: 1,
        reason: t("Reach {0} through Farringdon before the locked {1} Eurostar 報到.", { 0: approach.feederStation.station, 1: timeOnly(eurostar.start.dateTimeInISO) }),
    });
    const eligible = candidates.filter((candidate) => (includeConnection(candidate)
        && wallClockMinutes(candidate.arrival) <= wallClockMinutes(feederDeadline)
        && (!earliestDeparture
            || wallClockMinutes(candidate.departure) >= wallClockMinutes(earliestDeparture))));
    const prefix = [...eligible]
        .sort((first, second) => first.arrival.localeCompare(second.arrival))
        .at(-1);
    query.debug?.assess(candidates.filter((candidate) => candidate !== prefix), 'rejected', 'Rejected because this feeder could not satisfy the locked Eurostar walking, check-in, pass, or seed-boundary constraints.');
    if (!prefix)
        return null;
    const transfer = timedApproachTransfer(prefix, eurostar.start, checkInStart, approach.transferTemplate, approach.transferMinutes);
    if (!transfer)
        return null;
    const rebuilt = journeyFromLegs([...prefix.legs, transfer, ...normalized.legs.slice(approach.contextStart)], `locked-eurostar-${journey.id || journeyKey(journey)}`);
    if (!rebuilt)
        return null;
    rebuilt._appliedLondonOptimization = addFarringdon || journey._appliedLondonOptimization;
    rebuilt._activeVias = activeVias;
    return {
        journey: rebuilt,
        activeVias,
        eurostarDeparture: eurostar.start.dateTimeInISO,
        feederDeadline,
    };
}
export async function rebuildEurostarApproach({ journey, query, activeVias, eurostarMinutes, closeStations, earliestDeparture, includeConnection, }) {
    const normalized = withConfiguredEurostarCheckIn(journey, eurostarMinutes, closeStations);
    const eurostarIndex = normalized.legs.findIndex(isEurostar);
    if (eurostarIndex < 0)
        return { journey: normalized };
    const eurostar = normalized.legs[eurostarIndex];
    const eurostarDeparture = eurostar.start.dateTimeInISO;
    const contextStart = anchorContextStart(normalized, eurostarIndex);
    const checkInIndex = normalized.legs
        .slice(0, eurostarIndex)
        .findLastIndex((leg) => leg.type === 'CHKI');
    const checkInStart = checkInIndex >= 0
        ? normalized.legs[checkInIndex].start.dateTimeInISO
        : shiftWallClock(eurostar.start.dateTimeInISO, -eurostarMinutes);
    const contextStartTime = normalized.legs[contextStart]?.start.dateTimeInISO ?? checkInStart;
    const readyAt = wallClockMinutes(contextStartTime) < wallClockMinutes(checkInStart)
        ? contextStartTime
        : checkInStart;
    const transferTemplate = approachTransferBefore(normalized, contextStart, eurostar.start.id ?? '');
    const transferMinutes = transferTemplate
        ? approachTransferMinutes(transferTemplate, closeStations)
        : 0;
    const feederDeadline = shiftWallClock(readyAt, -transferMinutes);
    const feederPoint = transferTemplate?.start ?? eurostar.start;
    const feederStation = stationFromPoint(feederPoint);
    if (!feederStation)
        return { journey: null, eurostarDeparture };
    const tail = normalized.legs.slice(contextStart);
    let rebuiltLegs;
    // Eurail's location search and timetable can use different IDs for the same
    // station (for example 7015550 and 7015400 for London St Pancras). Treat the
    // aliases as the same origin instead of asking Hacon for a zero-length feeder.
    if (sameStationLocation(query.origin, feederStation)) {
        const walkingOptimized = Boolean(transferTemplate?._walkingOptimized
            || (transferTemplate && closeTransferEstimate(transferTemplate, true)));
        const transfer = transferTemplate ? {
            ...transferTemplate,
            id: `deadline-transfer-${journey.id}-${eurostar.id}`,
            start: {
                ...transferTemplate.start,
                dateTimeInISO: feederDeadline,
                time: pointTime(feederDeadline),
            },
            end: {
                ...transferTemplate.end,
                dateTimeInISO: readyAt,
                time: pointTime(readyAt),
            },
            duration: durationFromMinutes(transferMinutes),
            _walkingOptimized: walkingOptimized,
        } : null;
        rebuiltLegs = [...(transfer ? [transfer] : []), ...tail];
    }
    else {
        // A check-in deadline before the requested departure cannot be met;
        // paging earlier timetables would only find earlier departures.
        if (earliestDeparture && wallClockMinutes(feederDeadline) <= wallClockMinutes(earliestDeparture)) {
            return { journey: null, eurostarDeparture, departedBeforeRequestedTime: true };
        }
        const prefixVias = routeViasBetween(normalized, activeVias, -1, transferTemplate ? contextStart - 0.5 : contextStart, query.origin.id, feederStation.id);
        const prefix = await findMatchingJourney({
            source: query.source,
            transitModes: query.transitModes,
            routingOptions: query.routingOptions,
            earliestDeparture,
            origin: query.origin,
            destination: feederStation,
            vias: prefixVias,
            timestamp: feederDeadline,
            arrival: true,
            minChangeTime: query.minChangeTime,
            signal: query.signal,
            debug: query.debug,
            reason: t("Rebuild the feeder journey so it reaches the Eurostar 報到 deadline."),
        }, (candidate) => includeConnection(candidate)
            && wallClockMinutes(candidate.arrival) <= wallClockMinutes(feederDeadline)
            && (!earliestDeparture
                || wallClockMinutes(candidate.departure) >= wallClockMinutes(earliestDeparture)), (first, second) => wallClockMinutes(second.arrival) - wallClockMinutes(first.arrival));
        if (!prefix)
            return { journey: null, eurostarDeparture };
        const transfer = transferTemplate
            ? timedApproachTransfer(prefix, eurostar.start, readyAt, transferTemplate, transferMinutes)
            : null;
        if (transferTemplate && !transfer) {
            return { journey: null, eurostarDeparture };
        }
        rebuiltLegs = [...prefix.legs, ...(transfer ? [transfer] : []), ...tail];
    }
    const rebuilt = journeyFromLegs(rebuiltLegs, `eurostar-ready-${journey.id || journeyKey(journey)}`);
    if (!rebuilt)
        return { journey: null, eurostarDeparture };
    rebuilt._appliedLondonOptimization = journey._appliedLondonOptimization;
    rebuilt._activeVias = journey._activeVias;
    const departedBeforeRequestedTime = Boolean(earliestDeparture
        && wallClockMinutes(rebuilt.departure) < wallClockMinutes(earliestDeparture));
    return {
        journey: departedBeforeRequestedTime ? null : rebuilt,
        eurostarDeparture,
        departedBeforeRequestedTime,
    };
}
export async function prepareEurostarJourneySet({ query, initialJourneys, activeVias, eurostarMinutes, closeStations, includeJourney, includeConnection, targetCount = 5, maxAdditionalPages = 6, }) {
    const prepared = [];
    const seenRaw = new Set();
    const seenPrepared = new Set();
    const usedBoundaries = new Set();
    const earliestDeparture = query.arrival ? undefined : query.timestamp;
    let rejectedEurostarDeparture;
    let page = initialJourneys;
    // Callers choose whether a rejected Eurostar option may walk additional pages.
    // Batched top-level searches pass zero because every returned seed is optimized
    // by the outer loop; focused helper flows can retain a bounded page walk.
    for (let pageNumber = 0; prepared.length < targetCount && pageNumber <= maxAdditionalPages; pageNumber += 1) {
        const candidates = page.filter((journey) => {
            const key = journeyScheduleKey(journey);
            if (seenRaw.has(key) || !includeJourney(journey))
                return false;
            seenRaw.add(key);
            const eurostar = journey.legs.find(isEurostar);
            if (rejectedEurostarDeparture
                && eurostar
                && wallClockMinutes(eurostar.start.dateTimeInISO) <= wallClockMinutes(rejectedEurostarDeparture))
                return false;
            return true;
        });
        const rebuiltPage = await Promise.all(candidates.map((journey) => rebuildEurostarApproach({
            journey,
            query,
            activeVias,
            eurostarMinutes,
            closeStations,
            earliestDeparture,
            includeConnection,
        })));
        for (const result of rebuiltPage) {
            if (!result.departedBeforeRequestedTime || !result.eurostarDeparture)
                continue;
            if (!rejectedEurostarDeparture
                || wallClockMinutes(result.eurostarDeparture) > wallClockMinutes(rejectedEurostarDeparture))
                rejectedEurostarDeparture = result.eurostarDeparture;
        }
        for (const result of rebuiltPage) {
            const rebuilt = result.journey;
            if (!rebuilt)
                continue;
            if (rejectedEurostarDeparture
                && result.eurostarDeparture
                && wallClockMinutes(result.eurostarDeparture) <= wallClockMinutes(rejectedEurostarDeparture))
                continue;
            const key = journeyScheduleKey(rebuilt);
            if (seenPrepared.has(key))
                continue;
            seenPrepared.add(key);
            prepared.push(rebuilt);
            if (prepared.length >= targetCount)
                break;
        }
        if (prepared.length >= targetCount || pageNumber === maxAdditionalPages)
            break;
        const edge = journeyAtSearchEdge(page, query.arrival);
        if (!edge)
            break;
        const boundary = query.arrival
            ? shiftWallClock(edge.arrival, -1)
            : shiftWallClock(edge.departure, 1);
        if (usedBoundaries.has(boundary))
            break;
        usedBoundaries.add(boundary);
        try {
            page = await fetchJourneySet({
                ...query,
                timestamp: boundary,
                reason: 'Find more timetable options after Eurostar feeder or check-in validation rejected earlier candidates.',
            });
        }
        catch (error) {
            if (error.name === 'AbortError')
                throw error;
            break;
        }
    }
    return prepared;
}
export function eurostarBufferIssue(journey, reserveMinutes, closeStations) {
    for (let index = 0; index < journey.legs.length; index += 1) {
        const leg = journey.legs[index];
        if (!isEurostar(leg))
            continue;
        const requiredAt = shiftWallClock(leg.start.dateTimeInISO, -reserveMinutes);
        const checkinIndex = journey.legs.slice(0, index).findLastIndex((candidate) => candidate.type === 'CHKI');
        const previousIndex = checkinIndex >= 0 ? checkinIndex - 1 : index - 1;
        if (previousIndex < 0)
            continue;
        const previous = journey.legs[previousIndex];
        const close = closeTransferEstimate(previous, closeStations);
        const readyAt = close
            ? shiftWallClock(previous.start.dateTimeInISO, close.minutes)
            : previous.end.dateTimeInISO;
        const shortBy = wallClockMinutes(readyAt) - wallClockMinutes(requiredAt);
        if (shortBy > 0)
            return Math.ceil(shortBy);
    }
    return 0;
}
function rawTrainTypeLabel(leg) {
    const source = leg.trainType || leg.transport?.code || leg.transport?.type || 'T';
    const letters = source.replace(/[\d\s-]/g, '').match(/[A-Za-z]+/)?.[0];
    return (letters || 'T').toUpperCase();
}
// One badge per category, whichever source or operator runs the train.
// `tripCategory` is the category a train is saved under in Trip Record.
const TRAIN_CATEGORIES = {
    'high-speed': { badge: 'HSR', tripCategory: 'HSR' },
    intercity: { badge: 'IC', tripCategory: 'Intercity' },
    night: { badge: 'NT', tripCategory: 'Night Train' },
    'regional-express': { badge: 'EXP', tripCategory: 'Express' },
    regional: { badge: 'T', tripCategory: 'Train' },
    'city-transit': { badge: 'METRO', tripCategory: 'Metro' },
    bus: { badge: 'BUS', tripCategory: 'Bus' },
    ferry: { badge: 'FERRY', tripCategory: 'Ferry' },
};
export function trainTypeLabel(leg) {
    return TRAIN_CATEGORIES[trainBadgeClass(leg)]?.badge ?? rawTrainTypeLabel(leg);
}
export function trainTripCategory(leg) {
    return TRAIN_CATEGORIES[trainBadgeClass(leg)]?.tripCategory ?? null;
}
const MODE_BADGE_CLASSES = {
    HIGHSPEED_RAIL: 'high-speed', NIGHT_RAIL: 'night', LONG_DISTANCE: 'intercity', SUBWAY: 'city-transit', METRO: 'city-transit',
    TRAM: 'city-transit', FUNICULAR: 'city-transit', AERIAL_LIFT: 'city-transit', BUS: 'bus', COACH: 'bus', FERRY: 'ferry',
    AIRPLANE: 'other-transit', OTHER: 'other-transit',
};
export function trainBadgeClass(leg) {
    const modeClass = MODE_BADGE_CLASSES[leg.transport?.mode];
    if (modeClass)
        return isEurostar(leg) ? 'high-speed' : modeClass;
    const label = [rawTrainTypeLabel(leg), leg.trainType, leg.transport?.code, leg.transport?.type]
        .filter(Boolean)
        .join(' ')
        .toUpperCase();
    // European Sleeper's badge is also "ES".
    if (label.includes('EUROPEAN SLEEPER'))
        return 'night';
    if (isEurostar(leg) || /HIGH[_ ]?SPEED|FRECCIAROSSA|ITALO|(^|\s)(ES|TGV|ICE|AVE|THA|THALYS|EIP|RJX|OGV|FR)(\s|\d|$)/.test(label))
        return 'high-speed';
    if (/NIGHT|SLEEPER|(^|\s)(NT|NJ|EN)(\s|\d|$)/.test(label))
        return 'night';
    if (/INTERCITY|(^|\s)(IC|EC|EIC)(\s|\d|$)/.test(label))
        return 'intercity';
    if (/REGIONAL EXPRESS|(^|\s)(EXP|RE|REX)(\s|\d|$)/.test(label))
        return 'regional-express';
    return 'regional';
}
export function trainName(leg) {
    if (isCityTransitLeg(leg)) {
        const line = leg.transport?.line || leg.transport?.trainNumber;
        const destination = cleanDirection(leg.transport?.direction || leg.end.station);
        return `${leg.transport.type}${line ? ` ${line}` : ''}${destination ? ` (To ${destination})` : ''}`;
    }
    const uk = leg.start.country === 'United Kingdom';
    const serviceType = leg.transport?.type;
    const genericType = !serviceType || /^(train|express)$/i.test(serviceType);
    const service = isEurostar(leg)
        ? 'Eurostar'
        : uk || genericType
            ? leg.transport?.operatorName || serviceType || 'Train'
            : serviceType;
    const number = leg.transport?.trainNumber ? ` ${leg.transport.trainNumber}` : '';
    const destination = cleanDirection(leg.transport?.direction || leg.stops?.finalDestination?.station || leg.end.station);
    return `${service}${number}${destination ? ` (To ${destination})` : ''}`;
}
export function isOutsidePassNetwork(status) {
    return status === 'INVALID';
}
export function journeyHasOutOfPassService(journey) {
    return isOutsidePassNetwork(journey.journeyReservationStatus)
        || trainLegs(journey).some((leg) => isOutsidePassNetwork(leg.legReservationStatus));
}
export function statusLabel(status) {
    if (status === 'REQUIRED')
        return t("必須訂位");
    if (status === 'RECOMMENDED')
        return t("建議訂位");
    if (status === 'OPTIONAL')
        return t("可選訂位");
    if (isOutsidePassNetwork(status))
        return t("通行證不適用");
    return t("無需訂位");
}
export function statusClass(status) {
    if (status === 'REQUIRED')
        return 'required';
    if (status === 'RECOMMENDED')
        return 'recommended';
    if (status === 'OPTIONAL')
        return 'optional';
    if (isOutsidePassNetwork(status))
        return 'outside-pass';
    return 'not-needed';
}
export function legReservationPrice(leg, reservationClass) {
    return leg.prices?.find((price) => price.type === reservationClass)?.amount;
}
export function legReservationFee(leg, reservationClass) {
    const directAmount = legReservationPrice(leg, reservationClass);
    if (typeof directAmount === 'number')
        return { amount: directAmount, hasUnknown: false };
    if (reservationClass === 'FIRST_CLASS') {
        const secondClassAmount = legReservationPrice(leg, 'SECOND_CLASS');
        if (typeof secondClassAmount === 'number')
            return { amount: secondClassAmount, hasUnknown: false };
    }
    return {
        hasUnknown: (leg.legReservationStatus ?? 'NO_RESERVATION') !== 'NO_RESERVATION',
    };
}
export function journeyReservationFee(journey, reservationClass) {
    const requiredLegs = trainLegs(journey).filter((leg) => leg.legReservationStatus === 'REQUIRED');
    if (!requiredLegs.length)
        return { amount: 0, hasUnknown: false };
    const fees = requiredLegs.map((leg) => legReservationFee(leg, reservationClass));
    const knownAmounts = fees
        .map((fee) => fee.amount)
        .filter((amount) => typeof amount === 'number');
    const amount = knownAmounts.length
        ? knownAmounts.reduce((sum, value) => sum + value, 0)
        : typeof journey.price === 'number'
            ? journey.price
            : undefined;
    return {
        amount,
        hasUnknown: fees.some((fee) => fee.hasUnknown),
    };
}
export function journeyChangeCount(journey) {
    return Math.max(0, trainLegs(journey).length - 1);
}
export function reservationFeeText(fee) {
    const formatted = formatMoney(fee.amount);
    if (!formatted)
        return fee.hasUnknown ? 'Price not listed' : formatMoney(0) ?? '€0.00';
    return `${formatted}${fee.hasUnknown ? '+' : ''}`;
}
export function journeyReservationFees(journey) {
    return {
        second: journeyReservationFee(journey, 'SECOND_CLASS'),
        first: journeyReservationFee(journey, 'FIRST_CLASS'),
    };
}
export function stopTime(stop) {
    const time = stop.depTime ?? stop.arrTime ?? stop.time;
    return time ? `${String(time.hours).padStart(2, '0')}:${String(time.minutes).padStart(2, '0')}` : '—';
}
