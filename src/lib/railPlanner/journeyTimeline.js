// Turns a journey's legs into an alternating station/segment timeline for the
// results view. Walks, platform changes and local transfers between two
// services are folded into the station between them, so the station shows
// "{arrival station}/{departure station}" and their minutes count as transfer
// time; whatever is left of the connection gap is waiting time.
import { durationInMinutes, stationName } from './journey-planner.js';

const SEGMENT_TYPES = new Set(['TRAIN_TRAVEL', 'SELF_TRANSFER']);

function wallClockMinutes(value) {
    const time = Date.parse(value ?? '');
    return Number.isFinite(time) ? time / 60000 : null;
}
function differenceMinutes(from, to) {
    const start = wallClockMinutes(from);
    const end = wallClockMinutes(to);
    return start === null || end === null ? null : Math.round(end - start);
}
function joinedStationName(arrivalStation, departureStation) {
    const arrival = arrivalStation ? stationName(arrivalStation) : '';
    const departure = departureStation ? stationName(departureStation) : '';
    if (!arrival || !departure || arrival.toLocaleLowerCase() === departure.toLocaleLowerCase())
        return arrival || departure;
    return `${arrival}/${departure}`;
}
function stationNode(arrival, departure, connectors, previousSegment, nextSegment) {
    const walks = connectors.filter((leg) => leg.type !== 'CHKI');
    const checkIn = connectors.find((leg) => leg.type === 'CHKI') ?? null;
    const arrivalPoint = arrival ?? walks[0]?.start ?? null;
    const departurePoint = departure ?? walks.at(-1)?.end ?? null;
    const transferMinutes = walks.reduce((total, leg) => total + durationInMinutes(leg.duration), 0);
    // Waiting only makes sense between two timetabled services.
    const gap = previousSegment?.kind === 'train' && nextSegment?.kind === 'train'
        ? differenceMinutes(arrival?.dateTimeInISO, departure?.dateTimeInISO)
        : null;
    return {
        kind: 'station',
        name: joinedStationName(arrivalPoint?.station, departurePoint?.station),
        arrival: arrivalPoint,
        departure: departurePoint,
        arrivalPlatform: arrival?.platform ?? null,
        departurePlatform: departure?.platform ?? null,
        transferMinutes,
        waitMinutes: gap === null ? null : Math.max(0, gap - transferMinutes),
        walkingTransfer: walks.some((leg) => !leg.type.includes('PUBLIC_TRANSPORT')),
        publicTransportTransfer: walks.some((leg) => leg.type.includes('PUBLIC_TRANSPORT')),
        checkIn,
        connectors,
        isOrigin: !previousSegment,
        isDestination: !nextSegment,
        previousSegment,
        nextSegment,
    };
}
/**
 * @param {{ legs: any[] }} journey
 * @returns {any[]} station and segment items in travel order
 */
export function buildJourneyTimeline(journey) {
    const segments = [];
    const pending = [];
    let connectors = [];
    for (const [legIndex, leg] of (journey?.legs ?? []).entries()) {
        if (!SEGMENT_TYPES.has(leg.type)) {
            connectors.push(leg);
            continue;
        }
        pending.push(connectors);
        connectors = [];
        segments.push({ kind: leg.type === 'TRAIN_TRAVEL' ? 'train' : 'self-transfer', leg, legIndex });
    }
    pending.push(connectors);
    if (!segments.length)
        return [];
    const items = [];
    segments.forEach((segment, index) => {
        const previous = segments[index - 1] ?? null;
        items.push(stationNode(previous?.leg.end ?? null, segment.leg.start, pending[index], previous, segment));
        items.push(segment);
    });
    const last = segments.at(-1);
    items.push(stationNode(last.leg.end, null, pending.at(-1), last, null));
    return items;
}
