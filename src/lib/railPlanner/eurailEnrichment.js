import { STATUS_ORDER } from './constants.js';
import { resolveEurailStation } from './eurailStations.js';
import { fetchEurailTimetable, isOutsidePassNetwork, shiftWallClock, trainLegs, wallClockMinutes } from './journey-planner.js';
import { isRailMode } from './passCoverage.js';

// Transitous has no reservation, fare or pass data. After results appear, each
// Transitous train is looked up on the Eurail timetable; a matching Eurail
// train supplies reservation status, fees, facilities, the seat-availability
// enquiry and an authoritative pass check.
const MAX_CONCURRENT_LOOKUPS = 3;
const legCache = new Map();

export function legNeedsEurailCheck(leg) {
    return leg?.type === 'TRAIN_TRAVEL'
        && leg._source === 'transitous'
        && isRailMode(leg.transport?.mode)
        && !leg._eurailCheck;
}
export function journeyNeedsEurailCheck(journey) {
    return Boolean(journey?.legs?.some(legNeedsEurailCheck));
}
function digits(value) {
    return String(value ?? '').match(/\d+/)?.[0] ?? '';
}
// The same physical train: equal departure minute, arrival within a few
// minutes, and the same train number whenever both sources have one.
export function matchEurailLeg(leg, journeys) {
    const departure = wallClockMinutes(leg.start.dateTimeInISO);
    const arrival = wallClockMinutes(leg.end.dateTimeInISO);
    const number = digits(leg.transport?.trainNumber);
    const candidates = (Array.isArray(journeys) ? journeys : [])
        .map((journey) => trainLegs(journey))
        .filter((trains) => trains.length === 1)
        .map(([train]) => train)
        .filter((train) => Math.abs(wallClockMinutes(train.start.dateTimeInISO) - departure) <= 1
        && Math.abs(wallClockMinutes(train.end.dateTimeInISO) - arrival) <= 5);
    const numbered = candidates.filter((train) => {
        const trainNumber = digits(train.transport?.trainNumber ?? train.transport?.code);
        return !number || !trainNumber || trainNumber === number;
    });
    return numbered[0] ?? null;
}
// `listedOthers`: Eurail lists other trains on this section but not this one,
// which usually means the pass does not cover it.
export function withEurailLeg(leg, eurailLeg, listedOthers = false) {
    if (!eurailLeg) {
        return { ...leg, _eurailCheck: listedOthers ? 'unlisted' : 'unmatched' };
    }
    const status = eurailLeg.legReservationStatus ?? 'NO_RESERVATION';
    return {
        ...leg,
        legReservationStatus: status,
        prices: eurailLeg.prices,
        bookingInformation: eurailLeg.bookingInformation,
        facilities: eurailLeg.facilities ?? leg.facilities,
        _eurailLeg: eurailLeg,
        _eurailCheck: 'matched',
        _pass: {
            status: isOutsidePassNetwork(status) ? 'not-covered' : 'covered',
            reason: isOutsidePassNetwork(status) ? 'Eurail 時刻表確認此列車不適用通行證。' : '',
            source: 'eurail',
        },
    };
}
export function withRecomputedReservations(journey) {
    const trains = trainLegs(journey);
    const journeyReservationStatus = trains
        .map((leg) => leg.legReservationStatus ?? 'NO_RESERVATION')
        .sort((first, second) => (STATUS_ORDER[second] ?? 0) - (STATUS_ORDER[first] ?? 0))[0] ?? 'NO_RESERVATION';
    const required = trains
        .filter((leg) => leg.legReservationStatus === 'REQUIRED')
        .map((leg) => leg.prices?.find((price) => price.type === 'SECOND_CLASS')?.amount);
    const price = required.length && required.every((amount) => typeof amount === 'number')
        ? required.reduce((sum, amount) => sum + amount, 0)
        : undefined;
    return { ...journey, journeyReservationStatus, price };
}
async function lookupLeg(leg, signal) {
    const [origin, destination] = await Promise.all([
        resolveEurailStation({ ...leg.start, station: leg.start.station }, { signal }),
        resolveEurailStation({ ...leg.end, station: leg.end.station }, { signal }),
    ]);
    if (!origin || !destination)
        return { match: null, listedOthers: false };
    // Search by arrival: Eurail starts Eurostar journeys at check-in, so a
    // departure search from the train's own time would skip the train.
    const journeys = await fetchEurailTimetable({
        origin, destination, timestamp: shiftWallClock(leg.end.dateTimeInISO, 2), arrival: true,
        minChangeTime: 0, maxChange: 0, tripsNumber: 3, signal, debug: undefined,
        reason: 'Match a Transitous train on the Eurail timetable.',
    });
    return { match: matchEurailLeg(leg, journeys), listedOthers: journeys.some((journey) => trainLegs(journey).length === 1) };
}
function legKey(leg) {
    return [leg.start.id, leg.end.id, leg.start.dateTimeInISO, leg.end.dateTimeInISO, leg.transport?.trainNumber ?? ''].join('|');
}
async function eurailLegFor(leg, signal) {
    const key = legKey(leg);
    if (!legCache.has(key)) {
        legCache.set(key, lookupLeg(leg, signal).catch((error) => {
            legCache.delete(key);
            throw error;
        }));
    }
    return legCache.get(key);
}
async function runLimited(tasks, limit) {
    const results = new Array(tasks.length);
    let next = 0;
    async function worker() {
        while (next < tasks.length) {
            const index = next;
            next += 1;
            results[index] = await tasks[index]();
        }
    }
    await Promise.all(Array.from({ length: Math.min(limit, tasks.length) }, worker));
    return results;
}
/**
 * @param {any[]} journeys
 * @param {{ signal?: AbortSignal }} [options]
 */
export async function enrichJourneysWithEurail(journeys, { signal } = {}) {
    const pending = new Map();
    for (const journey of journeys) {
        for (const leg of journey.legs) {
            if (legNeedsEurailCheck(leg))
                pending.set(legKey(leg), leg);
        }
    }
    const keys = [...pending.keys()];
    const matches = await runLimited(keys.map((key) => async () => {
        try {
            return await eurailLegFor(pending.get(key), signal);
        }
        catch (error) {
            if (error.name === 'AbortError')
                throw error;
            return undefined;
        }
    }), MAX_CONCURRENT_LOOKUPS);
    const byKey = new Map(keys.map((key, index) => [key, matches[index]]));
    return journeys.map((journey) => {
        if (!journeyNeedsEurailCheck(journey))
            return journey;
        const legs = journey.legs.map((leg) => {
            if (!legNeedsEurailCheck(leg))
                return leg;
            const result = byKey.get(legKey(leg));
            return result === undefined ? { ...leg, _eurailCheck: 'error' } : withEurailLeg(leg, result.match, result.listedOthers);
        });
        return withRecomputedReservations({ ...journey, legs });
    });
}
