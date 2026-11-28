import { t } from '../i18n.js';
import { TRANSIT_MODE_OPTIONS, stationModesOutsideSelection } from './transitous.js';
import { FARRINGDON, MAX_TIMETABLE_BACKFILL_PAGES, } from './constants.js';
import { adjacentPublicTransport, keptNeighbourLegs, alternativeReadyDeadline, anchorContextStart, approachTransferBefore, approachTransferMinutes, closeTransferEstimate, compactRouteVias, composeJourneys, deduplicateIdenticalJourneys, fetchJourneySet, findMatchingJourney, findMatchingJourneys, initialEurostarNeedsFarringdonFeeder, insertAutomaticLondonHub, isCrossChannelEurostar, journeyDebugSources, journeyFromLegs, journeyHasRailEdgeAtStation, journeyHasOutOfPassService, journeyScheduleKey, journeyVisitsStationsInOrder, journeysWithoutDebugLineage, londonOptimizationForJourney, londonPublicTransfers, nextJourneySearchBoundary, normalizedSeedTripCount, prepareCloseStationJourneySet, prepareEurostarJourneySet, rebuildInitialEurostarViaFarringdon, retimePublicTransportBlock, retimeSelfTransfers, routeViasBetween, sameStationLocation, selfTransferSections, shiftWallClock, stPancrasEurostarIndex, stationCountry, stationFromPoint, stationName, timedApproachTransfer, timeOnly, toApiTimestamp, trainLegs, trainName, wallClockMinutes, withConfiguredEurostarCheckIn, } from './journey-planner.js';

// Timetable source and Transitous mode/routing preferences travel with every
// query built from a search, including later train adjustments.
export function routeSearchOptions(search) {
    return {
        source: search?.source === 'eurail' ? 'eurail' : 'transitous',
        transitModes: search?.transitModes,
        routingOptions: search?.routingOptions,
    };
}

// Transitous routes London transfers and station walks itself and has no
// pass data, so the London, close-station and pass options apply to Eurail only.
export function eurailOnlyOption(search, enabled) {
    return routeSearchOptions(search).source === 'eurail' && Boolean(enabled);
}

// Journeys saved before Transitous have no source setting and came from Eurail.
export function savedJourneySource(settings, journey) {
    if (settings?.source === 'eurail' || settings?.source === 'transitous')
        return settings.source;
    return journey?._source === 'transitous' ? 'transitous' : 'eurail';
}

// A same-named stop abroad (the Penzance bus stop in Brittany rather than
// Penzance station in Cornwall) only serves modes the search leaves out, so
// name it instead of reporting a bare empty result.
export function emptySearchMessage(snapshot) {
    const stations = [snapshot?.origin, ...(snapshot?.vias ?? []).flatMap((via) => [via, via?.resumeStation]), snapshot?.destination]
        .filter(Boolean);
    for (const station of stations) {
        const modes = stationModesOutsideSelection(station, snapshot?.transitModes);
        if (!modes.length)
            continue;
        const labels = TRANSIT_MODE_OPTIONS.filter((option) => option.modes.some((mode) => modes.includes(mode))).map((option) => t(option.label));
        const place = [station.area, stationCountry(station.station)].filter(Boolean).join(', ');
        return t("{0}（{1}）只有{2}服務，不在所選的交通方式內。請確認車站是否正確，或在設定中加入該交通方式。", {
            0: stationName(station.station),
            1: place,
            2: labels.join(' / ') || t("其他"),
        });
    }
    return t("找不到符合搜尋條件的路線。");
}

// The bar runs 8–SEED_STAGE_START% for the seed search, then across seeds to 98%.
const SEED_STAGE_START = 20;

export async function executeRailSearch(snapshot, options, context) {
    let controller;
    const { abortRef, debugMode, debugRequestIdRef, eurostarMinutes } = context;
    const londonOptimization = eurailOnlyOption(snapshot, context.londonOptimization);
    const closeStations = eurailOnlyOption(snapshot, context.closeStations);
    const excludeOutOfPass = eurailOnlyOption(snapshot, snapshot.excludeOutOfPass);
    const setEditingJourney = (...args) => { if (!controller || (!controller.signal.aborted && abortRef.current === controller))
        context.setEditingJourney?.(...args); };
    const setOriginalEditingJourney = (...args) => { if (!controller || (!controller.signal.aborted && abortRef.current === controller))
        context.setOriginalEditingJourney?.(...args); };
    const setEditLoading = (...args) => { if (!controller || (!controller.signal.aborted && abortRef.current === controller))
        context.setEditLoading?.(...args); };
    const setEditMessage = (...args) => { if (!controller || (!controller.signal.aborted && abortRef.current === controller))
        context.setEditMessage?.(...args); };
    const setTrainPicker = (...args) => { if (!controller || (!controller.signal.aborted && abortRef.current === controller))
        context.setTrainPicker?.(...args); };
    const setActiveTrainAdjustment = (...args) => { if (!controller || (!controller.signal.aborted && abortRef.current === controller))
        context.setActiveTrainAdjustment?.(...args); };
    const setLoading = (...args) => { if (!controller || (!controller.signal.aborted && abortRef.current === controller))
        context.setLoading?.(...args); };
    const setJourneys = (...args) => { if (!controller || (!controller.signal.aborted && abortRef.current === controller))
        context.setJourneys?.(...args); };
    const setDebugRequests = (...args) => { if (!controller || (!controller.signal.aborted && abortRef.current === controller))
        context.setDebugRequests?.(...args); };
    const setSelectedDebugRequestId = (...args) => { if (!controller || (!controller.signal.aborted && abortRef.current === controller))
        context.setSelectedDebugRequestId?.(...args); };
    const setSearchProgress = (...args) => { if (!controller || (!controller.signal.aborted && abortRef.current === controller))
        context.setSearchProgress?.(...args); };
    const setSearchProgressLabel = (...args) => { if (!controller || (!controller.signal.aborted && abortRef.current === controller))
        context.setSearchProgressLabel?.(...args); };
    const setError = (...args) => { if (!controller || (!controller.signal.aborted && abortRef.current === controller))
        context.setError?.(...args); };
    const setSortMode = (...args) => { if (!controller || (!controller.signal.aborted && abortRef.current === controller))
        context.setSortMode?.(...args); };
    const setLastSearch = (...args) => { if (!controller || (!controller.signal.aborted && abortRef.current === controller))
        context.setLastSearch?.(...args); };
    abortRef.current?.abort();
    controller = new AbortController();
    abortRef.current = controller;
    setEditingJourney(null);
    setOriginalEditingJourney(null);
    setEditLoading(false);
    setEditMessage('');
    setTrainPicker(null);
    setActiveTrainAdjustment(null);
    setLoading(true);
    setJourneys([]);
    setDebugRequests([]);
    setSelectedDebugRequestId(null);
    setSearchProgress(8);
    setSearchProgressLabel(t("正在搜尋時刻表…"));
    setError('');
    const debugRunRequestIds = new Set();
    const debug = debugMode ? {
        start: ({ origin: requestOrigin, destination: requestDestination, via, timestamp, arrival, reason }) => {
            const id = debugRequestIdRef.current;
            debugRequestIdRef.current += 1;
            debugRunRequestIds.add(id);
            setDebugRequests((current) => [...current, {
                    id,
                    origin: requestOrigin,
                    destination: requestDestination,
                    via,
                    timestamp,
                    arrival,
                    reason,
                    startedAt: Date.now(),
                    status: 'pending',
                }]);
            return id;
        },
        finish: (id, status, statusCode, result) => {
            setDebugRequests((current) => current.map((request) => request.id === id ? {
                ...request,
                ...result,
                status,
                statusCode,
                durationMs: Math.max(0, Date.now() - request.startedAt),
            } : request));
        },
        assess: (candidateJourneys, decision, reason) => {
            const sources = journeyDebugSources(candidateJourneys);
            if (!sources.length)
                return;
            setDebugRequests((current) => current.map((request) => {
                const tripIndexes = new Set(sources
                    .filter((source) => source.requestId === request.id)
                    .map((source) => source.tripIndex));
                if (!tripIndexes.size || !request.tripAssessments)
                    return request;
                return {
                    ...request,
                    tripAssessments: request.tripAssessments.map((assessment, tripIndex) => {
                        if (!tripIndexes.has(tripIndex))
                            return assessment;
                        const nextDecision = decision === 'accepted'
                            ? 'accepted'
                            : assessment.decision === 'accepted' || assessment.decision === 'rejected'
                                ? assessment.decision
                                : decision;
                        return {
                            ...assessment,
                            decision: nextDecision,
                            reasons: assessment.reasons.includes(reason) ? assessment.reasons : [...assessment.reasons, reason],
                        };
                    }),
                };
            }));
        },
        finalize: (finalJourneys, unresolvedReason) => {
            const finalSources = finalJourneys.flatMap((journey, finalIndex) => ((journey._debugSources ?? []).map((source) => ({ ...source, finalTripNumber: finalIndex + 1 }))));
            setDebugRequests((current) => current.map((request) => {
                if (!debugRunRequestIds.has(request.id) || !request.tripAssessments)
                    return request;
                return {
                    ...request,
                    tripAssessments: request.tripAssessments.map((assessment, tripIndex) => {
                        const finalTripNumbers = [...new Set(finalSources
                                .filter((source) => source.requestId === request.id && source.tripIndex === tripIndex)
                                .map((source) => source.finalTripNumber))];
                        if (finalTripNumbers.length) {
                            const reason = `Accepted as source data for final ${finalTripNumbers.length === 1 ? 'trip' : 'trips'} ${finalTripNumbers.map((number) => `#${number}`).join(', ')}.`;
                            return {
                                ...assessment,
                                decision: 'accepted',
                                finalTripNumbers,
                                reasons: assessment.reasons.includes(reason) ? assessment.reasons : [...assessment.reasons, reason],
                            };
                        }
                        const reason = unresolvedReason ?? 'Rejected because it was not selected for the final batched results after optimization, feasibility checks, sorting, and deduplication.';
                        return {
                            ...assessment,
                            decision: 'rejected',
                            finalTripNumbers: [],
                            reasons: assessment.reasons.includes(reason) ? assessment.reasons : [...assessment.reasons, reason],
                        };
                    }),
                };
            }));
        },
    } : undefined;
    try {
        const baseVias = compactRouteVias(snapshot.origin, snapshot.destination, snapshot.vias);
        const initialTimestamp = options?.timestamp ?? toApiTimestamp(snapshot.date, snapshot.time);
        const searchArrival = options?.arrival ?? snapshot.arrivalMode;
        const requestedSeedCount = normalizedSeedTripCount(snapshot.seedTripCount);
        const baseReason = options?.pagination
            ? `Load the ${searchArrival ? 'earlier' : 'later'} timetable page requested by the user.`
            : 'Run the initial timetable search for the requested route.';
        const baseQuery = {
            ...routeSearchOptions(snapshot),
            origin: snapshot.origin,
            destination: snapshot.destination,
            vias: baseVias,
            timestamp: initialTimestamp,
            arrival: searchArrival,
            minChangeTime: snapshot.minChangeTime,
            maxChange: snapshot.maxChange,
            reason: baseReason,
            signal: controller.signal,
            debug,
        };
        const routeAlreadyUsesFarringdon = [snapshot.origin, ...baseVias, snapshot.destination]
            .some((station) => sameStationLocation(station, FARRINGDON));
        const completedJourneys = [];
        const seenSeeds = new Set();
        const seenCompleted = new Set();
        let snapshotActiveVias = baseVias;
        let appliedLondonOptimization = false;
        const selectSeedJourneys = (candidates, boundary) => {
            const boundaryEligible = candidates.filter((journey) => (searchArrival
                ? wallClockMinutes(journey.arrival) <= wallClockMinutes(boundary)
                : wallClockMinutes(journey.departure) >= wallClockMinutes(boundary)));
            const orderedSeeds = [...boundaryEligible]
                .sort((first, second) => (searchArrival
                ? first.arrival.localeCompare(second.arrival)
                : first.departure.localeCompare(second.departure)));
            const selectedSeeds = (searchArrival ? orderedSeeds.reverse() : orderedSeeds)
                .slice(0, requestedSeedCount);
            debug?.assess(candidates.filter((journey) => !selectedSeeds.includes(journey)), 'rejected', 'Rejected because the trip was outside the requested boundary or batch limit.');
            return selectedSeeds;
        };
        setSearchProgress(9);
        setSearchProgressLabel(t("正在搜尋最多 {0} 條初始路線…", { 0: requestedSeedCount }));
        // Via routes are searched segment by segment; move the bar with them.
        const seedFetchProgress = (done, total) => setSearchProgress(Math.round(9 + ((done / total) * (SEED_STAGE_START - 9))));
        const seedCandidates = await fetchJourneySet({
            ...baseQuery,
            onSegment: seedFetchProgress,
            tripsNumber: requestedSeedCount,
            reason: `${baseReason} Fetch up to ${requestedSeedCount} seed trips in one timetable request.`,
        });
        let seedJourneys = selectSeedJourneys(seedCandidates, initialTimestamp);
        const usedSeedPageBoundaries = new Set([initialTimestamp]);
        let seedPageTimestamp = initialTimestamp;
        let seedPageNumber = 0;
        let examinedSeedCount = 0;
        while (seedJourneys.length) {
            let seedTimestamp = seedPageTimestamp;
            for (let seedIndex = 0; seedIndex < seedJourneys.length; seedIndex += 1) {
                if (completedJourneys.length >= requestedSeedCount) {
                    debug?.assess(seedJourneys.slice(seedIndex), 'rejected', 'Not optimized because the configured final-result count was already filled.');
                    break;
                }
                examinedSeedCount += 1;
                const seedNumber = examinedSeedCount;
                const seedDescription = seedPageNumber > 0
                    ? `backfill seed trip ${seedNumber}`
                    : `batched seed trip ${seedNumber}`;
                const progressIndex = Math.min(seedNumber - 1, requestedSeedCount - 1);
                const progressForStage = (stage) => seedPageNumber > 0
                    ? 98
                    : Math.min(98, Math.round(SEED_STAGE_START + (((progressIndex + stage) / requestedSeedCount) * (98 - SEED_STAGE_START))));
                const seedJourney = seedJourneys[seedIndex];
                const seedEdge = searchArrival ? seedJourney.arrival : seedJourney.departure;
                const seedFallsOutsideBoundary = searchArrival
                    ? wallClockMinutes(seedEdge) > wallClockMinutes(seedTimestamp)
                    : wallClockMinutes(seedEdge) < wallClockMinutes(seedTimestamp);
                if (seedFallsOutsideBoundary)
                    seedTimestamp = seedEdge;
                const seedQuery = {
                    ...baseQuery,
                    timestamp: seedTimestamp,
                    tripsNumber: 1,
                    reason: `${baseReason} Optimize ${seedDescription}.`,
                };
                // Transitous seeds reach a Eurostar just in time, so its check-in
                // feeder may leave before the raw seed; it only has to leave
                // after the requested time.
                const eurostarQuery = baseQuery.source === 'eurail' || searchArrival
                    ? seedQuery
                    : { ...seedQuery, timestamp: initialTimestamp };
                debug?.assess([seedJourney], 'needs-optimization', seedPageNumber > 0
                    ? `Selected as backfill seed trip ${seedIndex + 1} of ${seedJourneys.length} from follow-up enquiry ${seedPageNumber}.`
                    : `Selected as batched seed trip ${seedIndex + 1} of ${seedJourneys.length}.`);
                const nextSeedTimestamp = searchArrival
                    ? shiftWallClock(seedJourney.arrival, -1)
                    : shiftWallClock(seedJourney.departure, 1);
                const seedKey = journeyScheduleKey(seedJourney);
                if (seenSeeds.has(seedKey)) {
                    debug?.assess([seedJourney], 'rejected', 'Rejected because Eurail repeated a seed trip already processed during this search.');
                }
                else {
                    seenSeeds.add(seedKey);
                    seedJourney._activeVias = baseVias;
                    let nextJourneys = [seedJourney];
                    let activeVias = baseVias;
                    const initialEurostar = seedJourney.legs.find(isCrossChannelEurostar);
                    const outboundStPancrasEurostar = seedJourney.legs[stPancrasEurostarIndex(seedJourney)];
                    const initialEurostarNeedsFeeder = initialEurostarNeedsFarringdonFeeder(seedJourney, snapshot.origin);
                    let eurostarPrepared = false;
                    const includeJourney = (journey) => (!excludeOutOfPass || !journeyHasOutOfPassService(journey));
                    const selectedLondonOptimization = !outboundStPancrasEurostar && londonOptimization
                        ? londonOptimizationForJourney(seedJourney)
                        : null;
                    const routeAlreadyUsesLondonHub = selectedLondonOptimization
                        ? [snapshot.origin, ...baseVias, snapshot.destination]
                            .some((station) => sameStationLocation(station, selectedLondonOptimization.hub))
                        : false;
                    setSearchProgress(progressForStage(0.3));
                    setSearchProgressLabel(t("正在最佳化 {0}…", { 0: seedDescription }));
                    if (initialEurostarNeedsFeeder && londonOptimization) {
                        debug?.assess(nextJourneys, 'needs-optimization', 'Needs an arrive-by Farringdon feeder search while retaining this seed’s original Eurostar and downstream itinerary.');
                        let lockedResult = null;
                        let lockedFallbackReason = ('Retained the raw seed because no Farringdon feeder reached its locked Eurostar walking and check-in deadline.');
                        try {
                            lockedResult = await rebuildInitialEurostarViaFarringdon({
                                journey: seedJourney,
                                query: eurostarQuery,
                                requestedVias: baseVias,
                                eurostarMinutes,
                                addFarringdon: !routeAlreadyUsesFarringdon,
                                includeConnection: includeJourney,
                            });
                        }
                        catch (optimizationError) {
                            if (optimizationError.name === 'AbortError')
                                throw optimizationError;
                        }
                        if (lockedResult
                            && !routeAlreadyUsesFarringdon
                            && londonPublicTransfers(lockedResult.journey) > 0) {
                            debug?.assess([lockedResult.journey], 'rejected', 'Rejected because the automatic Farringdon feeder still requires public transport in London.');
                            lockedResult = null;
                            lockedFallbackReason = 'Retained the raw seed because the automatic Farringdon feeder still required public transport in London.';
                        }
                        if (lockedResult) {
                            debug?.assess(nextJourneys, 'rejected', 'Replaced only this seed’s London approach; its original Eurostar departure and downstream legs remain locked.');
                            debug?.assess([lockedResult.journey], 'needs-optimization', `Accepted the Farringdon feeder that reaches the calculated ${timeOnly(lockedResult.feederDeadline)} walking deadline for the ${timeOnly(lockedResult.eurostarDeparture)} Eurostar.`);
                            nextJourneys = [lockedResult.journey];
                            activeVias = lockedResult.activeVias;
                            eurostarPrepared = true;
                            if (!routeAlreadyUsesFarringdon) {
                                appliedLondonOptimization = true;
                                snapshotActiveVias = lockedResult.activeVias;
                            }
                        }
                        else {
                            debug?.assess(nextJourneys, 'needs-optimization', lockedFallbackReason);
                        }
                    }
                    else if (!outboundStPancrasEurostar
                        && selectedLondonOptimization
                        && !routeAlreadyUsesFarringdon
                        && !routeAlreadyUsesLondonHub) {
                        const londonJourney = nextJourneys[0];
                        const londonHubName = stationName(selectedLondonOptimization.hub.station);
                        debug?.assess(nextJourneys, 'needs-optimization', `Needs a ${londonHubName} chain-search attempt because this seed trip uses public transport between London terminals.`);
                        const optimizedVias = insertAutomaticLondonHub(baseVias, selectedLondonOptimization.hub, londonJourney, selectedLondonOptimization.transferIndex);
                        let optimizedCandidates = [];
                        try {
                            optimizedCandidates = await fetchJourneySet({
                                ...seedQuery,
                                vias: optimizedVias,
                                minChangeTime: Math.max(seedQuery.minChangeTime, selectedLondonOptimization.minimumConnectionMinutes),
                                reason: `Optimize ${seedDescription} through ${londonHubName}.`,
                            });
                        }
                        catch (optimizationError) {
                            if (optimizationError.name === 'AbortError')
                                throw optimizationError;
                        }
                        const boundaryEligibleOptimized = optimizedCandidates.filter((journey) => (searchArrival
                            ? wallClockMinutes(journey.arrival) <= wallClockMinutes(seedTimestamp)
                            : wallClockMinutes(journey.departure) >= wallClockMinutes(seedTimestamp)));
                        const railOnlyLondonCandidates = boundaryEligibleOptimized
                            .filter((journey) => londonPublicTransfers(journey) === 0);
                        debug?.assess(boundaryEligibleOptimized.filter((journey) => !railOnlyLondonCandidates.includes(journey)), 'rejected', `Rejected because the automatic ${londonHubName} route still requires public transport in London.`);
                        const orderedOptimized = railOnlyLondonCandidates
                            .sort((first, second) => (searchArrival
                            ? first.arrival.localeCompare(second.arrival)
                            : first.departure.localeCompare(second.departure)));
                        const optimizedJourney = searchArrival ? orderedOptimized.at(-1) : orderedOptimized[0];
                        if (optimizedJourney) {
                            optimizedJourney._appliedLondonOptimization = true;
                            optimizedJourney._activeVias = optimizedVias;
                            debug?.assess(nextJourneys, 'rejected', `Replaced by this seed trip’s feasible ${londonHubName} chain search.`);
                            debug?.assess([optimizedJourney], 'needs-optimization', `Accepted because every segment of the one-trip ${londonHubName} chain is time-feasible and no required London public transport remains.`);
                            nextJourneys = [optimizedJourney];
                            activeVias = optimizedVias;
                            appliedLondonOptimization = true;
                            snapshotActiveVias = optimizedVias;
                        }
                        else {
                            debug?.assess(optimizedCandidates.filter((journey) => !boundaryEligibleOptimized.includes(journey)), 'rejected', `Fell back because the ${londonHubName} chain was outside the requested time boundary.`);
                            debug?.assess(nextJourneys, 'needs-optimization', boundaryEligibleOptimized.length > 0
                                ? `Retained the original one-trip Eurail seed because the automatic ${londonHubName} route still required public transport in London.`
                                : `Retained the original one-trip Eurail seed because no feasible ${londonHubName} chain was returned.`);
                        }
                    }
                    if (excludeOutOfPass) {
                        const eligibleJourneys = nextJourneys.filter(includeJourney);
                        debug?.assess(nextJourneys.filter((journey) => !eligibleJourneys.includes(journey)), 'rejected', 'Rejected because this seed trip contains a service outside the Eurail Pass network.');
                        nextJourneys = eligibleJourneys;
                    }
                    if (nextJourneys.length && initialEurostar && !eurostarPrepared) {
                        setSearchProgress(progressForStage(0.5));
                        setSearchProgressLabel(t("正在固定 {0} 的 Eurostar 班次…", { 0: seedDescription }));
                        const journeysBeforeEurostarPreparation = nextJourneys;
                        nextJourneys = await prepareEurostarJourneySet({
                            query: {
                                ...eurostarQuery,
                                vias: activeVias,
                                reason: `Lock the initial Eurostar timing for ${seedDescription}.`,
                            },
                            initialJourneys: nextJourneys,
                            activeVias,
                            eurostarMinutes,
                            closeStations,
                            includeJourney,
                            includeConnection: includeJourney,
                            targetCount: 1,
                            maxAdditionalPages: 0,
                        });
                        eurostarPrepared = true;
                        debug?.assess(journeysWithoutDebugLineage(journeysBeforeEurostarPreparation, nextJourneys), 'rejected', t("Rejected because the feeder could not reach this seed’s original Eurostar 報到 deadline."));
                    }
                    if (nextJourneys.length) {
                        setSearchProgress(progressForStage(0.6));
                        setSearchProgressLabel(t("正在重新計算 {0} 的步行時間…", { 0: seedDescription }));
                        nextJourneys = await prepareCloseStationJourneySet({
                            journeys: nextJourneys,
                            query: {
                                ...seedQuery,
                                vias: activeVias,
                            },
                            activeVias,
                            closeStations,
                            lockedEurostarDeparture: initialEurostar?.start.dateTimeInISO,
                            includeConnection: includeJourney,
                        });
                        debug?.assess(nextJourneys, 'needs-optimization', initialEurostar
                            ? 'Close-station walks after the locked Eurostar use calculated walking time; its approach was not searched again.'
                            : 'Close-station walks use calculated walking time and the onward route was searched again for this seed trip.');
                    }
                    if (nextJourneys.length && !eurostarPrepared) {
                        setSearchProgress(progressForStage(0.82));
                        setSearchProgressLabel(t("正在確認 {0} 的 Eurostar 報到…", { 0: seedDescription }));
                        const journeysBeforeEurostarPreparation = nextJourneys;
                        nextJourneys = await prepareEurostarJourneySet({
                            query: {
                                ...eurostarQuery,
                                vias: activeVias,
                                reason: `Validate Eurostar timing for ${seedDescription}.`,
                            },
                            initialJourneys: nextJourneys,
                            activeVias,
                            eurostarMinutes,
                            closeStations,
                            includeJourney,
                            includeConnection: includeJourney,
                            targetCount: 1,
                            maxAdditionalPages: 0,
                        });
                        debug?.assess(journeysWithoutDebugLineage(journeysBeforeEurostarPreparation, nextJourneys), 'rejected', t("Rejected because this seed trip could not satisfy Eurostar 報到, feeder timing, or route eligibility."));
                    }
                    const completed = [...nextJourneys]
                        .filter(includeJourney)
                        .sort((first, second) => (searchArrival
                        ? first.arrival.localeCompare(second.arrival)
                        : first.departure.localeCompare(second.departure)))[0];
                    if (completed) {
                        const completedKey = journeyScheduleKey(completed);
                        if (seenCompleted.has(completedKey)) {
                            debug?.assess([completed], 'rejected', 'Rejected because optimization produced the same final trip as an earlier seed.');
                        }
                        else {
                            seenCompleted.add(completedKey);
                            completedJourneys.push(completed);
                            debug?.assess([completed], 'needs-optimization', `Finished optimizing ${seedDescription}.`);
                        }
                    }
                }
                seedTimestamp = nextSeedTimestamp;
            }
            if (completedJourneys.length >= requestedSeedCount
                || seedPageNumber >= MAX_TIMETABLE_BACKFILL_PAGES)
                break;
            const finalResultBoundary = nextJourneySearchBoundary(completedJourneys, searchArrival);
            const rawPageBoundary = nextJourneySearchBoundary(seedJourneys, searchArrival);
            let nextSeedPageTimestamp = finalResultBoundary;
            if (!nextSeedPageTimestamp || usedSeedPageBoundaries.has(nextSeedPageTimestamp)) {
                nextSeedPageTimestamp = rawPageBoundary;
            }
            if (!nextSeedPageTimestamp || usedSeedPageBoundaries.has(nextSeedPageTimestamp))
                break;
            usedSeedPageBoundaries.add(nextSeedPageTimestamp);
            seedPageNumber += 1;
            setSearchProgress(98);
            setSearchProgressLabel(t("正在補充路線（{0}/{1}）…", { 0: completedJourneys.length, 1: requestedSeedCount }));
            let additionalSeedCandidates;
            try {
                additionalSeedCandidates = await fetchJourneySet({
                    ...baseQuery,
                    timestamp: nextSeedPageTimestamp,
                    tripsNumber: requestedSeedCount,
                    reason: `${baseReason} Backfill final results from the next ${searchArrival ? 'earlier-arrival' : 'later-departure'} boundary with up to ${requestedSeedCount} more seed trips.`,
                });
            }
            catch (backfillError) {
                if (backfillError.name === 'AbortError')
                    throw backfillError;
                break;
            }
            seedJourneys = selectSeedJourneys(additionalSeedCandidates, nextSeedPageTimestamp);
            seedPageTimestamp = nextSeedPageTimestamp;
        }
        const orderedCompleted = completedJourneys
            .map((journey) => retimeSelfTransfers(journey, snapshot.minChangeTime))
            .filter(Boolean)
            .sort((a, b) => (searchArrival ? a.arrival.localeCompare(b.arrival) : a.departure.localeCompare(b.departure)));
        const finalDeduplication = deduplicateIdenticalJourneys(orderedCompleted);
        debug?.assess(finalDeduplication.duplicates, 'rejected', 'Rejected before display because every itinerary detail matches an earlier final trip.');
        const chronological = finalDeduplication.unique.slice(0, requestedSeedCount);
        setSearchProgress(100);
        setSearchProgressLabel(t("搜尋完成"));
        debug?.finalize(chronological);
        setJourneys(chronological);
        setSortMode(searchArrival ? 'arrival' : 'departure');
        setLastSearch({
            ...snapshot,
            excludeOutOfPass,
            seedTripCount: requestedSeedCount,
            vias: snapshotActiveVias,
            requestedVias: baseVias,
            appliedLondonOptimization,
        });
        if (!chronological.length)
            setError(emptySearchMessage(snapshot));
    }
    catch (searchError) {
        debug?.finalize([], `Rejected because the route search stopped: ${searchError.message || 'Unknown timetable error'}.`);
        if (searchError.name !== 'AbortError') {
            setError(searchError.message || t("時刻表服務暫時無法使用，請重試。"));
            setJourneys([]);
        }
    }
    finally {
        if (!controller.signal.aborted) {
            setLoading(false);
            setSearchProgress(0);
            setSearchProgressLabel(t("準備搜尋…"));
        }
    }
}

export async function loadRailAlternatives(journey, trainIndex, context) {
    let controller;
    const { lastSearch, abortRef } = context;
    const setEditingJourney = (...args) => { if (!controller || (!controller.signal.aborted && abortRef.current === controller))
        context.setEditingJourney?.(...args); };
    const setOriginalEditingJourney = (...args) => { if (!controller || (!controller.signal.aborted && abortRef.current === controller))
        context.setOriginalEditingJourney?.(...args); };
    const setError = (...args) => { if (!controller || (!controller.signal.aborted && abortRef.current === controller))
        context.setError?.(...args); };
    const setEditMessage = (...args) => { if (!controller || (!controller.signal.aborted && abortRef.current === controller))
        context.setEditMessage?.(...args); };
    const setActiveTrainAdjustment = (...args) => { if (!controller || (!controller.signal.aborted && abortRef.current === controller))
        context.setActiveTrainAdjustment?.(...args); };
    const setTrainPicker = (...args) => { if (!controller || (!controller.signal.aborted && abortRef.current === controller))
        context.setTrainPicker?.(...args); };
    const selectedTrain = journey.legs[trainIndex];
    if (!lastSearch || selectedTrain?.type !== 'TRAIN_TRAVEL')
        return;
    const anchorOrigin = stationFromPoint(selectedTrain.start);
    const anchorDestination = stationFromPoint(selectedTrain.end);
    if (!anchorOrigin || !anchorDestination) {
        setEditingJourney(journey);
        setOriginalEditingJourney((current) => current ?? journey);
        setError(t("此結果缺少車站編號，請重新確認車站後搜尋。"));
        return;
    }
    abortRef.current?.abort();
    controller = new AbortController();
    abortRef.current = controller;
    setEditingJourney(journey);
    setOriginalEditingJourney((current) => current ?? journey);
    setEditMessage('');
    setActiveTrainAdjustment(null);
    setError('');
    setTrainPicker({
        journey,
        trainIndex,
        originalTrain: selectedTrain,
        earlier: [],
        later: [],
        loading: true,
        error: '',
    });
    const minConnection = Math.max(0, lastSearch.minChangeTime);
    const passEligible = (candidate) => (!eurailOnlyOption(lastSearch, lastSearch.excludeOutOfPass) || !journeyHasOutOfPassService(candidate));
    try {
        const anchorVias = routeViasBetween(journey, journey._activeVias ?? lastSearch.vias, trainIndex - 0.01, trainIndex + 0.5, anchorOrigin.id, anchorDestination.id);
        const findAlternatives = (direction) => findMatchingJourneys({
            ...routeSearchOptions(lastSearch),
            origin: anchorOrigin,
            destination: anchorDestination,
            vias: [],
            timestamp: direction === 'earlier'
                ? shiftWallClock(selectedTrain.end.dateTimeInISO, -1)
                : shiftWallClock(selectedTrain.start.dateTimeInISO, 1),
            arrival: direction === 'earlier',
            minChangeTime: minConnection,
            maxChange: 0,
            tripsNumber: 5,
            signal: controller.signal,
        }, (candidate) => {
            const candidateTrains = trainLegs(candidate);
            if (candidateTrains.length !== 1
                || candidateTrains[0].id === selectedTrain.id
                || !passEligible(candidate)
                || !journeyVisitsStationsInOrder(candidate, anchorVias))
                return false;
            return direction === 'earlier'
                ? wallClockMinutes(candidateTrains[0].start.dateTimeInISO) < wallClockMinutes(selectedTrain.start.dateTimeInISO)
                    && wallClockMinutes(candidateTrains[0].end.dateTimeInISO) < wallClockMinutes(selectedTrain.end.dateTimeInISO)
                : wallClockMinutes(candidateTrains[0].start.dateTimeInISO) > wallClockMinutes(selectedTrain.start.dateTimeInISO);
        }, (first, second) => {
            const firstDeparture = trainLegs(first)[0]?.start.dateTimeInISO ?? first.departure;
            const secondDeparture = trainLegs(second)[0]?.start.dateTimeInISO ?? second.departure;
            return direction === 'earlier'
                ? wallClockMinutes(secondDeparture) - wallClockMinutes(firstDeparture)
                : wallClockMinutes(firstDeparture) - wallClockMinutes(secondDeparture);
        }, 5);
        const [earlier, later] = await Promise.all([findAlternatives('earlier'), findAlternatives('later')]);
        setTrainPicker((current) => current ? {
            ...current,
            earlier: earlier.slice(0, 5),
            later: later.slice(0, 5),
            loading: false,
            error: earlier.length || later.length ? '' : t("找不到此列車的替代直達班次。"),
        } : current);
    }
    catch (pickerError) {
        if (pickerError.name !== 'AbortError') {
            setTrainPicker((current) => current ? {
                ...current,
                loading: false,
                error: pickerError.message || t("暫時無法載入替代列車，請重試。"),
            } : current);
        }
    }
    finally {
        if (!controller.signal.aborted)
            setActiveTrainAdjustment(null);
    }
}

export async function adjustRailTrain(journey, trainIndex, alternative, direction, context) {
    let controller;
    const { eurostarMinutes, lastSearch, abortRef } = context;
    const closeStations = eurailOnlyOption(lastSearch, context.closeStations);
    const setTrainPicker = (...args) => { if (!controller || (!controller.signal.aborted && abortRef.current === controller))
        context.setTrainPicker?.(...args); };
    const setError = (...args) => { if (!controller || (!controller.signal.aborted && abortRef.current === controller))
        context.setError?.(...args); };
    const setEditingJourney = (...args) => { if (!controller || (!controller.signal.aborted && abortRef.current === controller))
        context.setEditingJourney?.(...args); };
    const setOriginalEditingJourney = (...args) => { if (!controller || (!controller.signal.aborted && abortRef.current === controller))
        context.setOriginalEditingJourney?.(...args); };
    const setEditLoading = (...args) => { if (!controller || (!controller.signal.aborted && abortRef.current === controller))
        context.setEditLoading?.(...args); };
    const setEditMessage = (...args) => { if (!controller || (!controller.signal.aborted && abortRef.current === controller))
        context.setEditMessage?.(...args); };
    const setActiveTrainAdjustment = (...args) => { if (!controller || (!controller.signal.aborted && abortRef.current === controller))
        context.setActiveTrainAdjustment?.(...args); };
    const selectedTrain = journey.legs[trainIndex];
    const adjustedAlternative = withConfiguredEurostarCheckIn(alternative, eurostarMinutes, closeStations);
    const replacementTrain = trainLegs(adjustedAlternative)[0];
    if (!lastSearch || selectedTrain?.type !== 'TRAIN_TRAVEL' || !replacementTrain)
        return false;
    const anchorOrigin = stationFromPoint(selectedTrain.start);
    const anchorDestination = stationFromPoint(selectedTrain.end);
    // Rebuild only the rail section holding this train; self-arranged gaps
    // and the sections beyond them stay fixed.
    const section = selfTransferSections(journey).find((candidate) => trainIndex >= candidate.start && trainIndex < candidate.end);
    const tripOrigin = stationFromPoint(journey.legs[section.start]?.start);
    const tripDestination = stationFromPoint(journey.legs[section.end - 1]?.end);
    const sectionAfterPosition = section.start > 0 ? section.start - 0.01 : -1;
    const sectionBeforePosition = section.end < journey.legs.length ? section.end - 0.01 : Number.POSITIVE_INFINITY;
    if (!anchorOrigin || !anchorDestination || !tripOrigin || !tripDestination) {
        setTrainPicker(null);
        setError(t("此結果缺少車站編號，請重新確認車站後搜尋。"));
        return false;
    }
    abortRef.current?.abort();
    controller = new AbortController();
    abortRef.current = controller;
    setTrainPicker(null);
    setEditingJourney(journey);
    setOriginalEditingJourney((current) => current ?? journey);
    setEditLoading(true);
    setEditMessage('');
    setActiveTrainAdjustment({ legIndex: trainIndex, direction });
    setError('');
    const minConnection = Math.max(0, lastSearch.minChangeTime);
    const passEligible = (candidate) => (!eurailOnlyOption(lastSearch, lastSearch.excludeOutOfPass) || !journeyHasOutOfPassService(candidate));
    const connectionEligible = passEligible;
    try {
        const contextStart = anchorContextStart(journey, trainIndex);
        const approachPublic = adjacentPublicTransport(journey, trainIndex, 'before');
        const approachPublicStation = approachPublic ? stationFromPoint(approachPublic.legs[0].start) : null;
        if (approachPublic && !approachPublicStation) {
            throw new Error(t("公共交通出發站缺少時刻表編號，無法重建接駁。"));
        }
        const approachDeadline = alternativeReadyDeadline(adjustedAlternative, minConnection, eurostarMinutes);
        const publicApproachLegs = approachPublic && approachPublicStation
            ? retimePublicTransportBlock(approachPublic.legs, approachDeadline, 'before')
            : null;
        const approachStation = publicApproachLegs && approachPublicStation ? approachPublicStation : anchorOrigin;
        const transferTemplate = publicApproachLegs
            ? null
            : approachTransferBefore(journey, contextStart, anchorOrigin.id);
        const prefixVias = routeViasBetween(journey, journey._activeVias ?? lastSearch.vias, sectionAfterPosition, publicApproachLegs && approachPublic ? approachPublic.startIndex : contextStart, tripOrigin.id, approachStation.id);
        const needsApproach = Boolean(publicApproachLegs)
            || tripOrigin.id !== approachStation.id
            || prefixVias.length > 0;
        const templateTransferMinutes = transferTemplate
            ? approachTransferMinutes(transferTemplate, closeStations)
            : 0;
        const fetchApproach = (deadline) => findMatchingJourney({
            ...routeSearchOptions(lastSearch),
            origin: tripOrigin,
            destination: approachStation,
            vias: prefixVias,
            timestamp: deadline,
            arrival: true,
            minChangeTime: minConnection,
            maxChange: lastSearch.maxChange,
            signal: controller.signal,
        }, (candidate) => connectionEligible(candidate)
            && wallClockMinutes(candidate.arrival) <= wallClockMinutes(deadline)
            && (!publicApproachLegs || journeyHasRailEdgeAtStation(candidate, approachStation, 'arrival')), (first, second) => wallClockMinutes(second.arrival) - wallClockMinutes(first.arrival));
        const findApproach = async () => {
            if (publicApproachLegs) {
                const publicDepartureDeadline = shiftWallClock(publicApproachLegs[0].start.dateTimeInISO, -minConnection);
                const needsPrefix = tripOrigin.id !== approachStation.id || prefixVias.length > 0;
                const prefix = needsPrefix ? await fetchApproach(publicDepartureDeadline) : null;
                if (needsPrefix && !prefix)
                    return null;
                const transfer = journeyFromLegs(publicApproachLegs, `approach-public-${journey.id}-${trainIndex}-${publicApproachLegs[0].start.dateTimeInISO}`);
                return { prefix, transfer };
            }
            let feederDeadline = shiftWallClock(approachDeadline, -templateTransferMinutes);
            let prefix = await fetchApproach(feederDeadline);
            if (!prefix)
                return null;
            let transfer = timedApproachTransfer(prefix, replacementTrain.start, approachDeadline, transferTemplate, templateTransferMinutes || undefined);
            if (transfer && !transferTemplate) {
                const dynamicClose = closeTransferEstimate(transfer, true);
                const dynamicMinutes = dynamicClose?.minutes ?? 5;
                feederDeadline = shiftWallClock(approachDeadline, -dynamicMinutes);
                if (wallClockMinutes(prefix.arrival) > wallClockMinutes(feederDeadline)) {
                    prefix = await fetchApproach(feederDeadline);
                    if (!prefix)
                        return null;
                    transfer = timedApproachTransfer(prefix, replacementTrain.start, approachDeadline);
                }
            }
            const transferPart = transfer
                ? journeyFromLegs([transfer], `approach-transfer-${prefix.id}-${trainIndex}`)
                : null;
            return { prefix, transfer: transferPart };
        };
        // Neighbouring trains stay unless their times clash with the
        // replacement; only a clashing side is searched again.
        const kept = keptNeighbourLegs(journey, trainIndex, section, adjustedAlternative);
        const rebuilt = [];
        const parts = [];
        if (kept.before) {
            const prefix = journeyFromLegs(kept.before, `fixed-prefix-${journey.id}-${trainIndex}`);
            if (prefix)
                parts.push(prefix);
            const missingTransfer = prefix
                ? timedApproachTransfer(prefix, replacementTrain.start, adjustedAlternative.departure)
                : null;
            const transferPart = missingTransfer
                ? journeyFromLegs([missingTransfer], `fixed-approach-transfer-${prefix.id}-${trainIndex}`)
                : null;
            if (transferPart)
                parts.push(transferPart);
        }
        else {
            rebuilt.push(t("接駁"));
            const earlierSections = journeyFromLegs(journey.legs.slice(0, section.start), `fixed-sections-${journey.id}-${trainIndex}`);
            if (earlierSections)
                parts.push(earlierSections);
            if (needsApproach) {
                const approach = await findApproach();
                if (!approach) {
                    throw new Error(isCrossChannelEurostar(replacementTrain)
                        ? t("找不到能在 {0} 報到截止前趕上此 Eurostar 的接駁。", { 0: timeOnly(approachDeadline) })
                        : t("找不到能趕上此列車的接駁。"));
                }
                if (approach.prefix)
                    parts.push(approach.prefix);
                if (approach.transfer)
                    parts.push(approach.transfer);
            }
        }
        parts.push(adjustedAlternative);
        if (kept.after) {
            const suffix = journeyFromLegs(kept.after, `fixed-suffix-${journey.id}-${trainIndex}`);
            if (suffix)
                parts.push(suffix);
        }
        else {
            rebuilt.push(t("後續"));
            const onwardPublic = adjacentPublicTransport(journey, trainIndex, 'after');
            const onwardPublicStation = onwardPublic ? stationFromPoint(onwardPublic.legs.at(-1)?.end) : null;
            if (onwardPublic && !onwardPublicStation) {
                throw new Error(t("公共交通到達站缺少時刻表編號，無法重建後續路線。"));
            }
            const onwardPublicLegs = onwardPublic && onwardPublicStation
                ? retimePublicTransportBlock(onwardPublic.legs, replacementTrain.end.dateTimeInISO, 'after')
                : null;
            if (onwardPublicLegs && onwardPublic) {
                const transfer = journeyFromLegs(onwardPublicLegs, `onward-public-${journey.id}-${trainIndex}-${onwardPublicLegs[0].start.dateTimeInISO}`);
                if (transfer)
                    parts.push(transfer);
            }
            const suffixOrigin = onwardPublicLegs && onwardPublicStation ? onwardPublicStation : anchorDestination;
            const suffixStartIndex = onwardPublicLegs && onwardPublic ? onwardPublic.endIndex : trainIndex;
            if (suffixOrigin.id !== tripDestination.id) {
                const alternativeArrival = adjustedAlternative.legs.at(-1)?.end.dateTimeInISO ?? adjustedAlternative.arrival;
                const suffixTimestamp = onwardPublicLegs?.at(-1)?.end.dateTimeInISO
                    ?? shiftWallClock(alternativeArrival, minConnection);
                const suffixThreshold = onwardPublicLegs
                    ? shiftWallClock(suffixTimestamp, minConnection)
                    : suffixTimestamp;
                const suffixVias = routeViasBetween(journey, journey._activeVias ?? lastSearch.vias, suffixStartIndex, sectionBeforePosition, suffixOrigin.id, tripDestination.id);
                const suffix = await findMatchingJourney({
                    ...routeSearchOptions(lastSearch),
                    origin: suffixOrigin,
                    destination: tripDestination,
                    vias: suffixVias,
                    timestamp: suffixTimestamp,
                    arrival: false,
                    minChangeTime: minConnection,
                    maxChange: lastSearch.maxChange,
                    signal: controller.signal,
                }, (candidate) => connectionEligible(candidate)
                    && (!onwardPublicLegs || wallClockMinutes(candidate.departure) >= wallClockMinutes(suffixTimestamp))
                    && wallClockMinutes(onwardPublicLegs
                        ? trainLegs(candidate)[0]?.start.dateTimeInISO ?? candidate.departure
                        : candidate.departure) >= wallClockMinutes(suffixThreshold)
                    && (!onwardPublicLegs || journeyHasRailEdgeAtStation(candidate, suffixOrigin, 'departure')), (first, second) => wallClockMinutes(onwardPublicLegs
                    ? trainLegs(first)[0]?.start.dateTimeInISO ?? first.departure
                    : first.departure) - wallClockMinutes(onwardPublicLegs
                    ? trainLegs(second)[0]?.start.dateTimeInISO ?? second.departure
                    : second.departure));
                if (!suffix)
                    throw new Error(t("已找到較晚列車，但找不到可行的後續連接。"));
                parts.push(suffix);
            }
            const laterSections = journeyFromLegs(journey.legs.slice(section.end), `fixed-later-sections-${journey.id}-${trainIndex}`);
            if (laterSections)
                parts.push(laterSections);
        }
        const retimed = retimeSelfTransfers(composeJourneys(parts), minConnection);
        if (!retimed)
            throw new Error(t("此變更與自行安排交通的時間衝突，請先調整前後路段的列車。"));
        const edited = withConfiguredEurostarCheckIn(retimed, eurostarMinutes, closeStations);
        edited.id = `edited-${direction}-${parts.map((part) => part.id).join('-')}`;
        edited._appliedLondonOptimization = journey._appliedLondonOptimization;
        edited._activeVias = journey._activeVias;
        setEditingJourney(edited);
        setEditMessage(rebuilt.length
                ? t("已將 {0} 替換為 {1}，並重建{2}路線。", { 0: trainName(selectedTrain), 1: trainName(replacementTrain), 2: rebuilt.join("/") })
                : t("已將 {0} 替換為 {1}。", { 0: trainName(selectedTrain), 1: trainName(replacementTrain) }));

        return true;
    }
    catch (adjustmentError) {
        if (adjustmentError.name !== 'AbortError') {
            setError(adjustmentError.message || t("暫時無法調整此列車，請重試。"));
        }
        return false;
    }
    finally {
        if (!controller.signal.aborted) {
            setEditLoading(false);
            setActiveTrainAdjustment(null);
        }
    }
}
