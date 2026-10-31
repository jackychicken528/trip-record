import { t } from '@/lib/i18n.js';
import { useLanguage } from '@/lib/LanguageContext';
import db from '@/api/localDb';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useUnsavedChanges } from '@/lib/UnsavedChangesContext';
import { linkedJourneyIsCurrent, standaloneJourney, favoriteRouteKey } from '../lib/railJourney.js';
import RailSaveDialog from '../components/rail/RailSaveDialog';
import PageHeader from '../components/design/PageHeader';
import './RailPlanner.css';
import { executeRailSearch, loadRailAlternatives, adjustRailTrain, savedJourneySource, eurailOnlyOption } from '../lib/railPlanner/workflow.js';
'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { MAX_SEED_TRIP_COUNT, } from '../lib/railPlanner/constants.js';
import { checkSeatAvailabilityForLeg, compactRouteVias, dateHeading, deduplicateIdenticalJourneys, durationInMinutes, journeyFromLegs, nextJourneySearchBoundary, normalizedSeedTripCount, normalizedMaxChange, normalizedStopoverMinutes, sameStationLocation, stationName, toApiTimestamp, validDepartureTime, validWallClockDateTime, wallClockMinutes, withEditedTrainTime, withUpdatedSeatAvailability, } from '../lib/railPlanner/journey-planner.js';
import { DebugRequestModal, DebugRequestTable } from '../components/rail/DebugPanel';
import { JourneyCard, JourneyOverview } from '../components/rail/JourneyCard';
import { TrainPickerModal } from '../components/rail/JourneyRows';
import { StationField } from '../components/rail/StationField';
import { historySearchDate, searchHistoryEntry, validSearchHistory, withSearchHistoryEntry, withoutSearchHistoryEntry } from '../lib/railPlanner/searchHistory.js';
import { DEFAULT_ROUTING_OPTIONS, DEFAULT_TRANSIT_MODE_IDS, TRANSFER_PACE_OPTIONS, TRANSIT_MODE_OPTIONS, TRANSIT_MODE_PRESETS, TRANSITOUS_SOURCES_URL, normalizedRoutingOptions, normalizedTransitModeIds } from '../lib/railPlanner/transitous.js';
import { enrichJourneysWithEurail, journeyNeedsEurailCheck } from '../lib/railPlanner/eurailEnrichment.js';
const MODE_GROUPS = [
    { id: 'rail', label: '鐵路' },
    { id: 'city', label: '市內交通' },
    { id: 'other', label: '其他交通' },
];
// Eurail station IDs are numeric; anything else came from Transitous.
function stationProvider(id) {
    return /^\d+$/.test(String(id)) ? {} : { provider: 'transitous' };
}
function currentLocalSearchTime() {
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const day = String(now.getDate()).padStart(2, '0');
    const hours = String(now.getHours()).padStart(2, '0');
    const minutes = String(now.getMinutes()).padStart(2, '0');
    return { date: `${year}-${month}-${day}`, time: `${hours}:${minutes}` };
}
function timeInputValue(value) {
    const cleaned = value.replace(/[^\d:]/g, '').slice(0, 5);
    if (cleaned.includes(':')) {
        const [hours, minutes = ''] = cleaned.split(':');
        return `${hours.slice(0, 2)}:${minutes.slice(0, 2)}`;
    }
    return cleaned.slice(0, 4);
}
function normalizedTimeInput(value) {
    const cleaned = timeInputValue(value);
    if (cleaned.includes(':')) {
        const [hours, minutes = ''] = cleaned.split(':');
        return `${hours.padStart(2, '0').slice(-2)}:${minutes.padStart(2, '0').slice(-2)}`;
    }
    if (cleaned.length === 4)
        return `${cleaned.slice(0, 2)}:${cleaned.slice(2)}`;
    if (cleaned.length === 3)
        return `0${cleaned.slice(0, 1)}:${cleaned.slice(1)}`;
    if (cleaned.length > 0)
        return `${cleaned.padStart(2, '0')}:00`;
    return '';
}
export default function RailPlanner() {
  useLanguage();
    const [initialSearchTime] = useState(currentLocalSearchTime);
    const [origin, setOrigin] = useState(null);
    const [destination, setDestination] = useState(null);
    const [vias, setVias] = useState([]);
    const viaKeyRef = useRef(0);
    const [draggedViaKey, setDraggedViaKey] = useState(null);
    const [date, setDate] = useState(initialSearchTime.date);
    const [time, setTime] = useState(initialSearchTime.time);
    const [arrivalMode, setArrivalMode] = useState(false);
    const [settingsOpen, setSettingsOpen] = useState(false);
    const [seedTripCount, setSeedTripCount] = useState(5);
    const [minChangeTime, setMinChangeTime] = useState(1);
    const [maxChange, setMaxChange] = useState(undefined);
    const [londonOptimization, setLondonOptimization] = useState(true);
    const [closeStations, setCloseStations] = useState(true);
    const [excludeOutOfPass, setExcludeOutOfPass] = useState(true);
    const [eurostarMinutes, setEurostarMinutes] = useState(60);
    const [transitModes, setTransitModes] = useState(DEFAULT_TRANSIT_MODE_IDS);
    const [routingOptions, setRoutingOptions] = useState(DEFAULT_ROUTING_OPTIONS);
    const [journeys, setJourneys] = useState([]);
    const [lastSearch, setLastSearch] = useState(null);
    const [editingJourney, setEditingJourney] = useState(null);
    const [originalEditingJourney, setOriginalEditingJourney] = useState(null);
    const [editLoading, setEditLoading] = useState(false);
    const [editMessage, setEditMessage] = useState('');
    const [trainPicker, setTrainPicker] = useState(null);
    const [activeTrainAdjustment, setActiveTrainAdjustment] = useState(null);
    const [sortMode, setSortMode] = useState('departure');
    const [loading, setLoading] = useState(false);
    const [searchProgress, setSearchProgress] = useState(0);
    const [searchProgressLabel, setSearchProgressLabel] = useState(t("準備搜尋…"));
    const [debugRequests, setDebugRequests] = useState([]);
    const [selectedDebugRequestId, setSelectedDebugRequestId] = useState(null);
    const debugRequestIdRef = useRef(0);
    const [error, setError] = useState('');
    const abortRef = useRef(null);
    const [saveJourney, setSaveJourney] = useState(null);
    const savingJourney = Boolean(saveJourney);
    const visibleTripLimit = lastSearch?.seedTripCount ?? normalizedSeedTripCount(seedTripCount);
    const sortedJourneys = useMemo(() => deduplicateIdenticalJourneys([...journeys]
        .sort((a, b) => (sortMode === 'departure' ? a.departure.localeCompare(b.departure) : a.arrival.localeCompare(b.arrival))))
        .unique.slice(0, visibleTripLimit), [journeys, sortMode, visibleTripLimit]);
    const selectedVias = vias.flatMap((via) => {
        if (!via.station)
            return [];
        return [{
                ...via.station,
                ...(via.timingMode === 'departure'
                    ? { departureTime: via.departureTime }
                    : { stopoverMinutes: normalizedStopoverMinutes(via.stopoverMinutes) }),
                ...(via.selfTransfer && via.resumeStation ? { resumeStation: via.resumeStation } : {}),
            }];
    });
    const resultOrigin = lastSearch?.origin ?? origin;
    const resultDestination = lastSearch?.destination ?? destination;
    const visibleJourneys = editingJourney ? [editingJourney] : sortedJourneys;
    const selectedDebugRequest = selectedDebugRequestId === null
        ? null
        : debugRequests.find((request) => request.id === selectedDebugRequestId) ?? null;
    const [params] = useSearchParams();
    const tripId = params.get('trip');
    const navigate = useNavigate();
    const { setDirty } = useUnsavedChanges();
    const [settings, setSettings] = useState(null);
    // The timetable source and debug mode are chosen on the Settings page.
    const source = settings?.rail_search_source === 'eurail' ? 'eurail' : 'transitous';
    const debugMode = Boolean(settings?.rail_debug_mode);
    const eurailSearch = source === 'eurail';
    const resultCloseStations = eurailOnlyOption(lastSearch ?? { source }, closeStations);
    const [storedTrips, setStoredTrips] = useState([]);
    const [favorites, setFavorites] = useState([]);
    const [searchHistory, setSearchHistory] = useState([]);
    const [favoriteBusy, setFavoriteBusy] = useState(false);
    const [loadedContext, setLoadedContext] = useState(null);
    const [legacyTrip, setLegacyTrip] = useState(null);
    const [storageLoading, setStorageLoading] = useState(true);
    const [reloadKey, setReloadKey] = useState(0);
    const pendingPickerRef = useRef(null);
    const skipPickerAfterSaveRef = useRef(null);
    const availabilityControllers = useRef(new Set());

    function restoreSavedJourney(record) {
      const prefs = { minChangeTime: 1, closeStations: true, eurostarMinutes: 60,
        excludeOutOfPass: true, londonOptimization: true, ...record.settings };
      setOrigin(record.origin);
      setDestination(record.destination);
      replaceViaRows(record.vias || [], record.journey.departure.slice(11, 16));
      setDate(record.searchDate || record.journey.departure.slice(0, 10));
      setTime(record.journey.departure.slice(11, 16));
      setArrivalMode(false);
      setMinChangeTime(prefs.minChangeTime);
      setMaxChange(prefs.maxChange);
      setCloseStations(prefs.closeStations);
      setEurostarMinutes(prefs.eurostarMinutes);
      setExcludeOutOfPass(prefs.excludeOutOfPass);
      setLondonOptimization(prefs.londonOptimization);
      const recordSource = savedJourneySource(record.settings, record.journey);
      setTransitModes(normalizedTransitModeIds(prefs.transitModes));
      setRoutingOptions(normalizedRoutingOptions(prefs.routingOptions));
      setJourneys([record.journey]);
      setEditingJourney(null);
      setOriginalEditingJourney(null);
      setLastSearch({ origin: record.origin, destination: record.destination,
        vias: record.vias || [], requestedVias: record.vias || [],
        date: record.searchDate || record.journey.departure.slice(0, 10), time: record.journey.departure.slice(11, 16),
        arrivalMode: false, seedTripCount: 1, minChangeTime: prefs.minChangeTime,
        maxChange: prefs.maxChange, excludeOutOfPass: prefs.excludeOutOfPass, source: recordSource,
        transitModes: normalizedTransitModeIds(prefs.transitModes), routingOptions: normalizedRoutingOptions(prefs.routingOptions),
        appliedLondonOptimization: Boolean(record.journey._appliedLondonOptimization) });
    }

    useEffect(() => {
      let active = true;
      abortRef.current?.abort();
      setStorageLoading(true);
      pendingPickerRef.current = null;
      setError('');
      setJourneys([]);
      setEditingJourney(null);
      setOriginalEditingJourney(null);
      setLastSearch(null);
      setTrainPicker(null);
      setLegacyTrip(null);
      setLoadedContext(null);
      Promise.all([db.entities.Trip.list('-date'), db.entities.TripSettings.list('-created_date', 1), db.entities.RailFavoriteRoute.list('-created_date')])
        .then(async ([trips, preferences, savedFavorites]) => {
          if (!active) return;
          setStoredTrips(trips);
          setSettings(preferences[0] || null);
          setSearchHistory(validSearchHistory(preferences[0]?.rail_search_history));
          setFavorites(savedFavorites);
          if (!tripId) {
            setOrigin(current => current || preferences[0]?.rail_default_origin || null);
            setDestination(current => current || preferences[0]?.rail_default_destination || null);
            return;
          }
          const trip = trips.find(item => item.id === tripId && !item.trashed_at && !item._shared);
          if (!trip) throw new Error(t("找不到可編輯的列車行程。"));
          const record = trip.rail_journey_id ? await db.entities.RailJourney.get(trip.rail_journey_id) : null;
          if (!active) return;
          const selectedEntry = record?.entries?.find(entry => entry.trip_id === tripId);
          const selectedLeg = record?.journey?.legs?.[selectedEntry?.leg_index];
          if (record && linkedJourneyIsCurrent(record, trips) && selectedLeg?.start?.id && selectedLeg?.end?.id) {
            setLoadedContext({ record, originalTrips: record.entries.map(entry => trips.find(item => item.id === entry.trip_id)) });
            const justSaved = skipPickerAfterSaveRef.current === tripId;
            skipPickerAfterSaveRef.current = null;
            pendingPickerRef.current = justSaved ? null : { journey: record.journey, index: record.entries.find(entry => entry.trip_id === tripId).leg_index };
            restoreSavedJourney(record);
            setEditMessage(justSaved ? t("已儲存至行程列表。") : t("已載入完整路線；選擇替代列車後可預覽並套用連接變更。"));
          } else {
            setLegacyTrip({ ...trip });
            setOrigin(trip.departure_station_id ? { id: trip.departure_station_id, station: trip.departure_station, ...stationProvider(trip.departure_station_id),
              geocoordinates: typeof trip.departure_lat === 'number' && typeof trip.departure_lng === 'number' ? { lat: trip.departure_lat, lon: trip.departure_lng } : undefined } : null);
            setDestination(trip.arrival_station_id ? { id: trip.arrival_station_id, station: trip.arrival_station, ...stationProvider(trip.arrival_station_id),
              geocoordinates: typeof trip.arrival_lat === 'number' && typeof trip.arrival_lng === 'number' ? { lat: trip.arrival_lat, lon: trip.arrival_lng } : undefined } : null);
            setDate(trip.date);
            setTime(trip.departure_time || '09:00');
            setEditMessage(record ? linkedJourneyIsCurrent(record, trips) ? t("此列車的連結資料不完整；請先確認車站及時間，以單一列車調整。") : t("原路線有列車已修改或移除；請確認車站及時間，以單一列車調整。") : t("請從搜尋結果確認車站及時間，再搜尋此列車的替代班次。"));
          }
        })
        .catch(loadError => { if (active) setError(loadError.message || t("無法載入行程。")); })
        .finally(() => { if (active) setStorageLoading(false); });
      return () => { active = false; abortRef.current?.abort(); };
    }, [tripId, reloadKey]);

    useEffect(() => {
      const pending = pendingPickerRef.current;
      if (!lastSearch || !pending) return;
      pendingPickerRef.current = null;
      void openTrainPicker(pending.journey, pending.index);
    }, [lastSearch]);

    useEffect(() => {
      setDirty(Boolean(saveJourney || (editingJourney && originalEditingJourney && editingJourney !== originalEditingJourney)));
      return () => setDirty(false);
    }, [saveJourney, editingJourney, originalEditingJourney, setDirty]);
    useEffect(() => () => { abortRef.current?.abort(); availabilityControllers.current.forEach(controller => controller.abort()); }, []);
    // Transitous has no reservation or pass data; look each train up on the
    // Eurail timetable once results are shown.
    useEffect(() => {
      const targets = [...journeys, ...(editingJourney ? [editingJourney] : [])].filter(journeyNeedsEurailCheck);
      if (!targets.length) return undefined;
      const controller = new AbortController();
      enrichJourneysWithEurail(targets, { signal: controller.signal })
        .then((enriched) => {
          if (controller.signal.aborted) return;
          const replacements = new Map(targets.map((journey, index) => [journey, enriched[index]]));
          setJourneys((current) => current.map((journey) => replacements.get(journey) ?? journey));
          setOriginalEditingJourney((current) => (current && current === editingJourney ? replacements.get(current) ?? current : current));
          setEditingJourney((current) => (current ? replacements.get(current) ?? current : current));
        })
        .catch(() => {});
      return () => controller.abort();
    }, [journeys, editingJourney]);

    async function runSearch(snapshot, options) { availabilityControllers.current.forEach(controller => controller.abort()); return executeRailSearch(snapshot, options, { abortRef, setEditingJourney, setOriginalEditingJourney, setEditLoading, setEditMessage, setTrainPicker, setActiveTrainAdjustment, setLoading, setJourneys, setDebugRequests, setSelectedDebugRequestId, setSearchProgress, setSearchProgressLabel, setError, debugMode, debugRequestIdRef, londonOptimization, closeStations, eurostarMinutes, setSortMode, setLastSearch }); }
    async function submitSearch(event, route) {
        event?.preventDefault();
        const searchOrigin = route?.origin ?? origin;
        const searchDestination = route?.destination ?? destination;
        const searchDate = route?.date ?? date;
        const searchTime = route?.time ?? time;
        const searchArrivalMode = route?.arrivalMode ?? arrivalMode;
        if (!searchOrigin || !searchDestination) {
            setError(t("請從搜尋結果選取出發站及到達站。"));
            return;
        }
        if (!validDepartureTime(searchTime)) {
            setError(t("請輸入有效的 24 小時制時間（HH:mm）。"));
            return;
        }
        const invalidDepartureViaIndex = route ? -1 : vias.findIndex((via) => (via.station
            && via.timingMode === 'departure'
            && !validDepartureTime(via.departureTime)));
        if (invalidDepartureViaIndex >= 0) {
            setSettingsOpen(true);
            setError(t("請確認第 {0} 個途經站的出發時間。", { 0: invalidDepartureViaIndex + 1 }));
            return;
        }
        const missingResumeViaIndex = route ? -1 : vias.findIndex((via) => via.station && via.selfTransfer && !via.resumeStation);
        if (missingResumeViaIndex >= 0) {
            setSettingsOpen(true);
            setError(t("請選擇第 {0} 個途經站自行安排交通後的出發站。", { 0: missingResumeViaIndex + 1 }));
            return;
        }
        const routeVias = compactRouteVias(searchOrigin, searchDestination, route?.vias ?? selectedVias);
        if (sameStationLocation(searchOrigin, searchDestination) && routeVias.length === 0) {
            setError(t("出發站與到達站相同，請加入至少一個不同的途經站。"));
            return;
        }
        const snapshot = {
            origin: searchOrigin,
            destination: searchDestination,
            vias: routeVias,
            date: searchDate,
            time: searchTime,
            arrivalMode: searchArrivalMode,
            seedTripCount: normalizedSeedTripCount(seedTripCount),
            minChangeTime: Math.max(0, minChangeTime),
            maxChange: normalizedMaxChange(maxChange),
            excludeOutOfPass,
            source,
            transitModes: normalizedTransitModeIds(transitModes),
            routingOptions: normalizedRoutingOptions(routingOptions),
        };
        void rememberSearch(snapshot);
        await runSearch(snapshot);
    }
    async function rememberSearch(snapshot) {
        const next = withSearchHistoryEntry(searchHistory, searchHistoryEntry(snapshot));
        setSearchHistory(next);
        await persistSearchHistory(next);
    }
    async function persistSearchHistory(next) {
        try {
            if (settings?.id) {
                await db.entities.TripSettings.update(settings.id, { rail_search_history: next });
            }
            else {
                const created = await db.entities.TripSettings.create({ rail_search_history: next });
                setSettings(created);
            }
        }
        catch (historyError) {
            console.error('Failed to save rail search history:', historyError);
        }
    }
    function removeHistoryEntry(entry) {
        const next = withoutSearchHistoryEntry(searchHistory, entry);
        setSearchHistory(next);
        void persistSearchHistory(next);
    }
    function loadHistoryEntry(entry) {
        const searchDate = historySearchDate(entry, currentLocalSearchTime().date, date);
        setOrigin(entry.origin);
        setDestination(entry.destination);
        replaceViaRows(entry.vias, entry.time);
        setDate(searchDate);
        setTime(entry.time);
        setArrivalMode(entry.arrivalMode);
        setEditMessage('');
        void submitSearch(null, { origin: entry.origin, destination: entry.destination, vias: entry.vias,
            date: searchDate, time: entry.time, arrivalMode: entry.arrivalMode })
            .then(() => window.requestAnimationFrame(() => document.getElementById('results-heading')?.scrollIntoView({ behavior: 'smooth', block: 'start' })));
    }
    function viaRouteLabel(routeVias) {
        return routeVias.map((via) => (via.resumeStation
            ? `${stationName(via.station)} ⇢ ${stationName(via.resumeStation.station)}`
            : stationName(via.station))).join(' → ');
    }
    async function openTrainPicker(journey, trainIndex) { return loadRailAlternatives(journey, trainIndex, { lastSearch, setEditingJourney, setOriginalEditingJourney, setError, abortRef, setEditMessage, setActiveTrainAdjustment, setTrainPicker }); }
    async function applyTrainAdjustment(journey, trainIndex, alternative, direction, editedTime) { return adjustRailTrain(journey, trainIndex, alternative, direction, editedTime, { eurostarMinutes, closeStations, lastSearch, setTrainPicker, setError, abortRef, setEditingJourney, setOriginalEditingJourney, setEditLoading, setEditMessage, setActiveTrainAdjustment }); }
    async function editTrainTime(journey, trainIndex, endpoint, value) {
        const selectedTrain = journey.legs[trainIndex];
        if (selectedTrain?.type !== 'TRAIN_TRAVEL' || !lastSearch)
            return false;
        if (!validWallClockDateTime(value)) {
            setError(t("請輸入此列車有效的車站當地日期與時間。"));
            return false;
        }
        const timestamp = toApiTimestamp(value.slice(0, 10), value.slice(11));
        const originalTime = endpoint === 'departure'
            ? selectedTrain.start.dateTimeInISO
            : selectedTrain.end.dateTimeInISO;
        if (wallClockMinutes(timestamp) === wallClockMinutes(originalTime)) {
            setError('');
            return true;
        }
        const editedTrain = withEditedTrainTime(selectedTrain, endpoint, timestamp);
        if (durationInMinutes(editedTrain.duration) <= 0) {
            setError(t("到達時間必須晚於出發時間，請確認日期與時間。"));
            return false;
        }
        const alternative = journeyFromLegs([editedTrain], `manual-${endpoint}-${selectedTrain.id}-${timestamp}`);
        if (!alternative)
            return false;
        return applyTrainAdjustment(journey, trainIndex, alternative, endpoint === 'departure' ? 'earlier' : 'later', endpoint);
    }
    function closeTrainPicker() {
        if (trainPicker?.loading)
            abortRef.current?.abort();
        setTrainPicker(null);
        setActiveTrainAdjustment(null);
    }
    function exitTripEdit() {
        if (editLoading || trainPicker?.loading)
            abortRef.current?.abort();
        setEditingJourney(null);
        setOriginalEditingJourney(null);
        setEditLoading(false);
        setEditMessage('');
        setTrainPicker(null);
        setActiveTrainAdjustment(null);
        setError('');
    }
    function resetTripEdit() {
        if (!originalEditingJourney)
            return;
        if (editLoading || trainPicker?.loading)
            abortRef.current?.abort();
        setEditingJourney(originalEditingJourney);
        setEditLoading(false);
        setEditMessage(t("已還原路線變更。"));
        setTrainPicker(null);
        setActiveTrainAdjustment(null);
        setError('');
    }
    async function checkSeatForLeg(journey, legIndex) {
        const controller = new AbortController();
        availabilityControllers.current.add(controller);
        let checkedLeg;
        try { checkedLeg = await checkSeatAvailabilityForLeg(journey.legs[legIndex], controller.signal); }
        catch (availabilityError) { if (availabilityError.name === 'AbortError') return; throw availabilityError; }
        finally { availabilityControllers.current.delete(controller); }
        if (controller.signal.aborted) return;
        if (editingJourney?.id === journey.id) {
            setEditingJourney((current) => current?.id === journey.id
                ? withUpdatedSeatAvailability(current, legIndex, checkedLeg)
                : current);
            return;
        }
        setJourneys((current) => current.map((candidate) => (candidate === journey || candidate.id === journey.id
            ? withUpdatedSeatAvailability(candidate, legIndex, checkedLeg)
            : candidate)));
    }
    async function changePage(direction) {
        if (!lastSearch || !journeys.length)
            return;
        const boundary = nextJourneySearchBoundary(journeys, direction === 'earlier');
        if (!boundary)
            return;
        await runSearch({
            ...lastSearch,
            vias: lastSearch.requestedVias,
        }, {
            timestamp: boundary,
            arrival: direction === 'earlier',
            pagination: true,
        });
        window.requestAnimationFrame(() => document.getElementById('results-heading')?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
    }
    const settingsSummary = [
        selectedVias.length ? t("{0} 個途經站", { 0: selectedVias.length }) : t("直達"),
        ...(selectedVias.some((via) => (validDepartureTime(via.departureTime)
            || normalizedStopoverMinutes(via.stopoverMinutes ?? 0) > 0)) ? [t('含停留時間')] : []),
        t('{0} 條初始路線', { 0: normalizedSeedTripCount(seedTripCount) }),
        t('{0} 分鐘轉乘', { 0: minChangeTime }),
        ...(maxChange === undefined ? [] : [t('{0} 次轉乘', { 0: maxChange })]),
        source === 'eurail' ? 'Eurail' : t('Transitous · {0} 種交通工具', { 0: normalizedTransitModeIds(transitModes).length }),
        t('{0} 分鐘 Eurostar 報到', { 0: eurostarMinutes }),
        ...(eurailSearch && excludeOutOfPass ? [t('僅通行證適用列車')] : []),
        ...(debugMode ? [t('除錯已開啟')] : []),
    ].join(' · ');
    function toggleTransitMode(id, enabled) {
        setTransitModes((current) => {
            const next = enabled ? [...new Set([...current, id])] : current.filter((mode) => mode !== id);
            // MOTIS treats an empty mode list as "no transit at all".
            return next.length ? normalizedTransitModeIds(next) : current;
        });
    }
    function updateRoutingOption(key, value) {
        setRoutingOptions((current) => normalizedRoutingOptions({ ...current, [key]: value }));
    }
    function moveVia(fromKey, toKey) {
        if (fromKey === toKey)
            return;
        setVias((current) => {
            const fromIndex = current.findIndex((via) => via.key === fromKey);
            const toIndex = current.findIndex((via) => via.key === toKey);
            if (fromIndex < 0 || toIndex < 0)
                return current;
            const next = [...current];
            const [moved] = next.splice(fromIndex, 1);
            next.splice(toIndex, 0, moved);
            return next;
        });
    }
    function addVia() {
        const key = viaKeyRef.current;
        viaKeyRef.current += 1;
        setVias((current) => [...current, {
                key,
                station: null,
                timingMode: 'stopover',
                stopoverMinutes: 0,
                departureTime: time,
                selfTransfer: false,
                resumeStation: null,
            }]);
    }
    function chooseArrivalMode(nextArrivalMode) {
        setArrivalMode(nextArrivalMode);
        if (!nextArrivalMode)
            return;
        setVias((current) => current.map((via) => (via.timingMode === 'departure'
            ? { ...via, timingMode: 'stopover', stopoverMinutes: 0 }
            : via)));
    }
    function replaceViaRows(nextVias, fallbackTime) {
        setVias(nextVias.map(({ resumeStation, ...via }) => {
            const key = viaKeyRef.current;
            viaKeyRef.current += 1;
            return {
                key,
                station: via,
                selfTransfer: Boolean(resumeStation?.id),
                resumeStation: resumeStation?.id ? resumeStation : null,
                timingMode: validDepartureTime(via.departureTime) ? 'departure' : 'stopover',
                stopoverMinutes: normalizedStopoverMinutes(via.stopoverMinutes ?? 0),
                departureTime: validDepartureTime(via.departureTime) ? via.departureTime : fallbackTime,
            };
        }));
    }
    function loadFavorite(favorite) {
      setOrigin(favorite.origin);
      setDestination(favorite.destination);
      const favoriteVias = favorite.vias.map(({ departureTime: _departureTime, ...via }) => ({ ...via, stopoverMinutes: via.resumeStation ? via.stopoverMinutes ?? 0 : 0 }));
      replaceViaRows(favoriteVias, time);
      setEditMessage('');
      void submitSearch(null, { origin: favorite.origin, destination: favorite.destination, vias: favoriteVias })
        .then(() => window.requestAnimationFrame(() => document.getElementById('results-heading')?.scrollIntoView({ behavior: 'smooth', block: 'start' })));
    }
    async function saveFavorite() {
      setFavoriteBusy(true);
      try {
        const route = { origin, destination, vias: selectedVias.map(({ stopoverMinutes, departureTime: _departureTime, ...station }) => (station.resumeStation ? { ...station, stopoverMinutes } : station)) };
        const key = favoriteRouteKey(route);
        const favorite = await db.entities.RailFavoriteRoute.create(route);
        setFavorites(previous => previous.some(item => favoriteRouteKey(item) === key) ? previous : [favorite, ...previous]);
        setEditMessage(t("已儲存常用路線。"));
      } catch (favoriteError) { setError(favoriteError.message); }
      finally { setFavoriteBusy(false); }
    }
    async function removeFavorite(favorite) {
      setFavoriteBusy(true);
      try {
        await db.entities.RailFavoriteRoute.delete(favorite.id);
        setFavorites(previous => previous.filter(item => item.id !== favorite.id));
      } catch (favoriteError) { setError(favoriteError.message); }
      finally { setFavoriteBusy(false); }
    }
    function loadStandalone() {
      try {
        const original = { ...legacyTrip, date, departure_time: time };
        const journey = standaloneJourney(original, origin, destination);
        const record = { origin, destination, vias: [], searchDate: date, journey,
          settings: { minChangeTime, maxChange, closeStations, eurostarMinutes, excludeOutOfPass, londonOptimization, source, transitModes, routingOptions } };
        setLoadedContext({ replaceTripId: legacyTrip.id, originalTrips: [storedTrips.find(trip => trip.id === legacyTrip.id)] });
        pendingPickerRef.current = { journey, index: 0 };
        restoreSavedJourney(record);
        setLegacyTrip(null);
      } catch (legacyError) { setError(legacyError.message); }
    }
    function openSaveTrip(journey) {
      if (!lastSearch) return;
      setSaveJourney(journey);
    }
    function savedJourney(result) {
      setStoredTrips(previous => [...previous.filter(trip => !result.trips.some(saved => saved.id === trip.id))
        .map(trip => result.trashedTripIds.includes(trip.id) ? { ...trip, trashed_at: result.journey.updated_date } : trip), ...result.trips]);
      setLoadedContext({ record: result.journey, originalTrips: result.trips });
      setSaveJourney(null);
      restoreSavedJourney(result.journey);
      setDirty(false);
      setEditMessage(t("已儲存至行程列表。"));
      const original = loadedContext?.originalTrips?.find(trip => trip.id === tripId);
      const selected = result.trips.find(trip => trip.id === tripId)
        || (original && result.trips.find(trip => original.departure_station_id && original.arrival_station_id
          ? trip.departure_station_id === original.departure_station_id && trip.arrival_station_id === original.arrival_station_id
          : stationName(trip.departure_station) === stationName(original.departure_station) && stationName(trip.arrival_station) === stationName(original.arrival_station)))
        || result.trips[0];
      if (selected.id !== tripId) {
        skipPickerAfterSaveRef.current = selected.id;
        navigate(`/rail?trip=${encodeURIComponent(selected.id)}`, { replace: true });
      }
    }

    return (<div className="app-page rail-planner-page site-shell" id="rail-top">
      <div className="rail-page-header"><PageHeader title={t("列車搜尋")} subtitle={t("搜尋歐洲列車、收藏常用路線，並直接加入你的行程。")} backTo="/" /></div>
      <section className="rail-favorites" aria-label={t("常用路線")}>
        <div className="rail-favorites-heading"><h2>{t("常用路線")}</h2><button type="button" onClick={saveFavorite} disabled={!origin || !destination || favoriteBusy || storageLoading}>{t("☆ 儲存目前路線")}</button></div>
        {favorites.length ? <div className="rail-favorite-list">{favorites.map(favorite => <div className="rail-favorite" key={favorite.id}>
          <button type="button" onClick={() => loadFavorite(favorite)} title={viaRouteLabel(favorite.vias)}>
            {stationName(favorite.origin.station)} → {stationName(favorite.destination.station)}
            {favorite.vias.length > 0 && <small>{t("經")} {viaRouteLabel(favorite.vias)}</small>}
          </button><button type="button" onClick={() => removeFavorite(favorite)} disabled={favoriteBusy} aria-label={t("移除常用路線 {0} 至 {1}", { 0: favorite.origin.station, 1: favorite.destination.station })}>×</button>
        </div>)}</div> : <p>{t("選好起點、終點與途經站後，即可儲存常用路線。點擊常用路線會立即搜尋列車。")}</p>}
      </section>
      <section className="rail-favorites rail-history" aria-label={t("最近搜尋")}>
        <div className="rail-favorites-heading"><h2>{t("最近搜尋")}</h2></div>
        {searchHistory.length ? <div className="rail-favorite-list">{searchHistory.map(entry => <div className="rail-favorite" key={entry.searched_at}>
          <button type="button" onClick={() => loadHistoryEntry(entry)} disabled={loading || storageLoading} title={viaRouteLabel(entry.vias)}>
            {stationName(entry.origin.station)} → {stationName(entry.destination.station)}
            <small>{entry.arrivalMode ? t("此時間前到達") : t("出發")} {entry.time}{entry.vias.length > 0 && <> · {t("經")} {viaRouteLabel(entry.vias)}</>}</small>
          </button><button type="button" onClick={() => removeHistoryEntry(entry)} aria-label={t("移除最近搜尋 {0} 至 {1}", { 0: entry.origin.station, 1: entry.destination.station })}>×</button>
        </div>)}</div> : <p>{t("最近 10 次搜尋的路線會顯示在這裡，點擊即可再次搜尋。")}</p>}
      </section>
      {legacyTrip && <section className="rail-legacy" aria-label={t("確認原列車")}>
        <h2>{legacyTrip.service_name}{t("：確認原列車")}</h2><p>{t("請在下方確認兩端車站、出發日期與時間。此操作只調整這一班列車。")}</p>
        <div className="rail-legacy-fields"><label>{t("原到達時間")}<input type="time" value={legacyTrip.arrival_time || ''} onChange={event => setLegacyTrip(previous => ({ ...previous, arrival_time: event.target.value }))} /></label>
        <label>{t("到達日偏移")}<input type="number" min="0" max="30" value={legacyTrip.arrival_day_offset || 0} onChange={event => setLegacyTrip(previous => ({ ...previous, arrival_day_offset: Number(event.target.value) }))} /></label>
        <button type="button" disabled={!origin || !destination || !time || !legacyTrip.arrival_time} onClick={loadStandalone}>{t("搜尋此列車的較早／較晚班次")}</button></div>
      </section>}

      <form className="planner" aria-label={t("列車路線搜尋")} onSubmit={submitSearch}>
        <div className="search-grid">
          <StationField key={`origin-${legacyTrip?.id || 'search'}`} initialQuery={legacyTrip?.departure_station || ''} label={t("出發站")} selected={origin} onSelect={setOrigin} inputId="origin-station"/>
          <button className="swap-button" type="button" aria-label={t("交換出發站及到達站")} onClick={() => {
            const previousOrigin = origin;
            setOrigin(destination);
            setDestination(previousOrigin);
        }}>⇄</button>
          <StationField key={`destination-${legacyTrip?.id || 'search'}`} initialQuery={legacyTrip?.arrival_station || ''} label={t("到達站")} selected={destination} onSelect={setDestination} inputId="destination-station"/>
          <label className="field date-field">
            <span>{t("日期")}</span>
            <input type="date" value={date} onChange={(event) => setDate(event.target.value)} aria-label={t("出發日期")} required/>
            <small>{t("車站當地時間")}</small>
          </label>
          <div className="field time-field">
            <label htmlFor="journey-time">{t("時間")}</label>
            <input id="journey-time" type="text" inputMode="numeric" autoComplete="off" maxLength={5} placeholder="HH:mm" value={time} onChange={(event) => setTime(timeInputValue(event.target.value))} onBlur={(event) => setTime(normalizedTimeInput(event.target.value))} aria-label={arrivalMode ? t("到達時間（24 小時制）") : t("出發時間（24 小時制）")} required/>
            <div className="time-mode" role="group" aria-label={t("以出發或到達時間搜尋")}>
              <button className={!arrivalMode ? 'active' : ''} type="button" onClick={() => chooseArrivalMode(false)}>{t("出發")}</button>
              <button className={arrivalMode ? 'active' : ''} type="button" onClick={() => chooseArrivalMode(true)}>{t("此時間前到達")}</button>
            </div>
          </div>
          <button className="search-button" type="submit" disabled={loading || storageLoading}>{loading ? 'Searching…' : <>{t("搜尋列車")} <span aria-hidden="true">→</span></>}</button>
        </div>
        {loading && (<div className="search-progress" role="status" aria-live="polite">
            <div className="search-progress-meta">
              <span>{t(searchProgressLabel)}</span>
              <strong>{searchProgress}%</strong>
            </div>
            <div className="search-progress-track" role="progressbar" aria-label={t("列車搜尋進度")} aria-valuemin={0} aria-valuemax={100} aria-valuenow={searchProgress}>
              <span style={{ width: `${searchProgress}%` }}/>
            </div>
          </div>)}
        <div className="planner-toolbar">
          <button className="settings-trigger" type="button" aria-expanded={settingsOpen} aria-controls="route-settings" onClick={() => setSettingsOpen((open) => !open)}>
            <span className="settings-gear" aria-hidden="true">◎</span> {t("路線設定")}
            <span className="settings-summary">{settingsSummary}</span>
            <span className={`settings-chevron ${settingsOpen ? 'open' : ''}`} aria-hidden="true">⌄</span>
          </button>
        </div>
        {settingsOpen && (<div className="settings-panel" id="route-settings">
            <section className="via-settings">
              <div className="settings-heading"><span><strong>{t("途經車站")}</strong><small>{arrivalMode ? t("到達時間搜尋僅使用停留分鐘。") : t("加入途經站、調整順序並設定停留時間。")}</small></span><button type="button" onClick={addVia}>{t("+ 加入途經站")}</button></div>
              {vias.length === 0 ? <div className="empty-vias">{t("沒有途經站")}</div> : (<div className="via-list">
                  {vias.map((via, index) => (<div className={`via-row ${draggedViaKey === via.key ? 'is-dragging' : ''}`} key={via.key} onDragOver={(event) => {
                        event.preventDefault();
                        event.dataTransfer.dropEffect = 'move';
                    }} onDrop={(event) => {
                        event.preventDefault();
                        const sourceKey = draggedViaKey ?? Number(event.dataTransfer.getData('text/plain'));
                        if (Number.isInteger(sourceKey))
                            moveVia(sourceKey, via.key);
                        setDraggedViaKey(null);
                    }}>
                      <button className="via-drag-handle" type="button" draggable aria-label={t("調整第 {0} 個途經站順序，可使用上下方向鍵。", { 0: index + 1 })} title={t("拖曳調整順序")} onDragStart={(event) => {
                        event.dataTransfer.effectAllowed = 'move';
                        event.dataTransfer.setData('text/plain', String(via.key));
                        setDraggedViaKey(via.key);
                    }} onDragEnd={() => setDraggedViaKey(null)} onKeyDown={(event) => {
                        if (event.key === 'ArrowUp' && index > 0) {
                            event.preventDefault();
                            moveVia(via.key, vias[index - 1].key);
                        }
                        if (event.key === 'ArrowDown' && index < vias.length - 1) {
                            event.preventDefault();
                            moveVia(via.key, vias[index + 1].key);
                        }
                    }}><span className="via-order">{index + 1}</span><span className="via-grip" aria-hidden="true">⠿</span></button>
                      <div className="via-stations">
                        <StationField label={via.selfTransfer ? t("途經 {0}：列車到達", { 0: index + 1 }) : t("途經 {0}", { 0: index + 1 })} selected={via.station} onSelect={(station) => setVias((current) => current.map((item) => item.key === via.key ? { ...item, station } : item))} inputId={`via-station-${via.key}`}/>
                        <label className="via-self-transfer">
                          <input type="checkbox" checked={via.selfTransfer} onChange={(event) => setVias((current) => current.map((item) => item.key === via.key ? { ...item, selfTransfer: event.target.checked } : item))}/>
                          <span>{t("自行安排交通至另一車站")}</span>
                        </label>
                        {via.selfTransfer && <StationField label={t("途經 {0}：繼續出發", { 0: index + 1 })} selected={via.resumeStation} onSelect={(station) => setVias((current) => current.map((item) => item.key === via.key ? { ...item, resumeStation: station } : item))} inputId={`via-resume-station-${via.key}`}/>}
                      </div>
                      <div className="via-timing">
                        <div className="via-timing-mode" role="group" aria-label={t("第 {0} 個途經站的時間規則", { 0: index + 1 })}>
                          <button className={via.timingMode === 'stopover' ? 'active' : ''} type="button" aria-pressed={via.timingMode === 'stopover'} onClick={() => setVias((current) => current.map((item) => (item.key === via.key ? { ...item, timingMode: 'stopover' } : item)))}>{via.selfTransfer ? t("所需時間") : t("停留時間")}</button>
                          <button className={via.timingMode === 'departure' ? 'active' : ''} type="button" aria-pressed={via.timingMode === 'departure'} disabled={arrivalMode} title={arrivalMode ? t("途經站的指定出發時間僅適用於出發時間搜尋。") : undefined} onClick={() => setVias((current) => current.map((item) => (item.key === via.key
                        ? { ...item, timingMode: 'departure', stopoverMinutes: 0 }
                        : item)))}>{t("指定出發時間")}</button>
                        </div>
                        {via.timingMode === 'stopover' ? (<label className="via-timing-value">
                            <span className="sr-only">{t("途經站停留分鐘")} {index + 1}</span>
                            <input type="number" min="0" step="1" inputMode="numeric" value={via.stopoverMinutes} onChange={(event) => setVias((current) => current.map((item) => (item.key === via.key
                            ? { ...item, stopoverMinutes: normalizedStopoverMinutes(Number(event.target.value)) }
                            : item)))}/>
                            <em>{t("分鐘")}</em>
                          </label>) : (<label className="via-timing-value via-departure-value">
                            <span className="sr-only">{t("途經站出發時間")} {index + 1}</span>
                            <input type="text" inputMode="numeric" autoComplete="off" maxLength={5} placeholder="HH:mm" value={via.departureTime} onChange={(event) => setVias((current) => current.map((item) => (item.key === via.key ? { ...item, departureTime: timeInputValue(event.target.value) } : item)))} onBlur={(event) => setVias((current) => current.map((item) => (item.key === via.key ? { ...item, departureTime: normalizedTimeInput(event.target.value) } : item)))} required/>
                            <em>{t("當地")}</em>
                          </label>)}
                      </div>
                      <button className="remove-via" type="button" aria-label={t("移除第 {0} 個途經站", { 0: index + 1 })} onClick={() => setVias((current) => current.filter((item) => item.key !== via.key))}>×</button>
                    </div>))}
                </div>)}
            </section>
            <div className="settings-side">
              {!eurailSearch && (<section className="transit-settings" aria-labelledby="transit-settings-heading">
                <div className="settings-heading"><span><strong id="transit-settings-heading">{t("Transitous 交通工具與路線")}</strong><small>{t("Transitous（MOTIS）涵蓋列車、地鐵、電車及巴士，並自行計算轉乘步行。時刻表來源可在設定頁更改。")}</small></span></div>
                <fieldset className="transit-mode-settings">
                  <legend className="sr-only">{t("交通工具")}</legend>
                  <div className="transit-mode-presets">
                    {TRANSIT_MODE_PRESETS.map((preset) => (<button type="button" key={preset.id} onClick={() => setTransitModes(preset.modes)} aria-pressed={normalizedTransitModeIds(transitModes).join() === preset.modes.join()}>{t(preset.label)}</button>))}
                  </div>
                  {MODE_GROUPS.map((group) => (<div className="transit-mode-group" key={group.id}>
                      <span className="transit-mode-group-label">{t(group.label)}</span>
                      <div className="transit-mode-list">
                        {TRANSIT_MODE_OPTIONS.filter((option) => option.group === group.id).map((option) => (<label className="transit-mode-chip" key={option.id}>
                            <input type="checkbox" checked={transitModes.includes(option.id)} onChange={(event) => toggleTransitMode(option.id, event.target.checked)}/>
                            <span>{t(option.label)}</span>
                          </label>))}
                      </div>
                    </div>))}
                  <div className="routing-controls motis-options">
                    <label className="number-setting"><span><strong>{t("額外轉乘時間")}</strong><small>{t("每次轉乘另加預留")}</small></span><span className="number-input"><input type="number" min="0" max="60" value={routingOptions.additionalTransferTime} onChange={(event) => updateRoutingOption('additionalTransferTime', Number(event.target.value))}/><em>{t("分鐘")}</em></span></label>
                    <div className="number-setting"><span><strong>{t("轉乘速度")}</strong><small>{t("按車站轉乘時間放大")}</small></span><span className="transit-mode-presets" role="group" aria-label={t("轉乘速度")}>{TRANSFER_PACE_OPTIONS.map((option) => (<button type="button" key={option.id} onClick={() => updateRoutingOption('transferTimeFactor', option.factor)} aria-pressed={routingOptions.transferTimeFactor === option.factor}>{t(option.label)} {option.factor}×</button>))}</span></div>
                    <label className="switch-setting"><span><strong>{t("避開強制訂位列車")}</strong><small>{t("只使用無需訂位的班次")}</small></span><input type="checkbox" checked={routingOptions.noCompulsoryReservation} onChange={(event) => updateRoutingOption('noCompulsoryReservation', event.target.checked)}/><i aria-hidden="true"/></label>
                    <label className="switch-setting"><span><strong>{t("無障礙路線")}</strong><small>{t("轉乘步行路線適合輪椅")}</small></span><input type="checkbox" checked={routingOptions.wheelchair} onChange={(event) => updateRoutingOption('wheelchair', event.target.checked)}/><i aria-hidden="true"/></label>
                    <label className="switch-setting"><span><strong>{t("攜帶單車")}</strong><small>{t("只使用可攜帶單車的班次")}</small></span><input type="checkbox" checked={routingOptions.requireBikeTransport} onChange={(event) => updateRoutingOption('requireBikeTransport', event.target.checked)}/><i aria-hidden="true"/></label>
                  </div>
                </fieldset>
              </section>)}
              <section className="routing-controls">
                <label className="number-setting"><span><strong>{t("初始路線數")}</strong><small>{t("批次取得、逐條最佳化")}</small></span><span className="number-input"><input type="number" min="1" max={MAX_SEED_TRIP_COUNT} value={seedTripCount} onChange={(event) => setSeedTripCount(normalizedSeedTripCount(Number(event.target.value)))}/><em>{t("條")}</em></span></label>
                <label className="number-setting"><span><strong>{t("最短轉乘時間")}</strong><small>{t("兩班列車之間")}</small></span><span className="number-input"><input type="number" min="0" max="180" value={minChangeTime} onChange={(event) => setMinChangeTime(Number(event.target.value))}/><em>{t("分鐘")}</em></span></label>
                <label className="number-setting"><span><strong>{t("最多轉乘次數")}</strong><small>{t("0 表示直達；途經站路段各自計算")}</small></span><span className="number-input"><input type="number" min="0" step="1" inputMode="numeric" placeholder={t("不限")} value={maxChange ?? ''} onChange={(event) => setMaxChange(normalizedMaxChange(event.target.value === '' ? undefined : Number(event.target.value)))}/><em>{t("次")}</em></span></label>
                <label className="number-setting"><span><strong>{t("Eurostar 報到")}</strong><small>{t("出發前預留時間")}</small></span><span className="number-input"><input type="number" min="30" max="180" value={eurostarMinutes} onChange={(event) => setEurostarMinutes(Math.max(30, Number(event.target.value)))}/><em>{t("分鐘")}</em></span></label>
                {eurailSearch && (<>
                    <label className="switch-setting"><span><strong>{t("倫敦轉乘最佳化")}</strong><small>{t("經 Farringdon 或 Liverpool Street")}</small></span><input type="checkbox" checked={londonOptimization} onChange={(event) => setLondonOptimization(event.target.checked)}/><i aria-hidden="true"/></label>
                    <label className="switch-setting"><span><strong>{t("鄰近車站步行時間")}</strong><small>{t("按距離估算 1 公里內的步行")}</small></span><input type="checkbox" checked={closeStations} onChange={(event) => setCloseStations(event.target.checked)}/><i aria-hidden="true"/></label>
                    <label className="switch-setting"><span><strong>{t("排除通行證不適用路線")}</strong><small>{t("僅顯示通行證適用列車")}</small></span><input type="checkbox" checked={excludeOutOfPass} onChange={(event) => setExcludeOutOfPass(event.target.checked)}/><i aria-hidden="true"/></label>
                  </>)}
              </section>
            </div>
          </div>)}
      </form>

      <section className="results-section" aria-labelledby="results-heading" aria-busy={loading || editLoading || trainPicker?.loading}>
        <div className="results-header">
          <div>
            <p className="eyebrow">{lastSearch ? dateHeading(lastSearch.date).toUpperCase() : t("準備出發")}</p>
            <h2 id="results-heading">{resultOrigin && resultDestination ? <>{stationName(resultOrigin.station)} <span>{t("至")}</span> {stationName(resultDestination.station)}</> : t("選擇列車路線")}</h2>
          </div>
          {editingJourney ? (<div className="trip-edit-header-actions">
              <button type="button" onClick={resetTripEdit} disabled={editLoading}>{t("還原路線")}</button>
              <button type="button" onClick={exitTripEdit}>{t("返回所有搜尋結果")}</button>
            </div>) : journeys.length > 0 && (<div className="results-tools">
              <span>{Math.min(visibleTripLimit, journeys.length)} {t("個選項")}</span>
              <div className="sort-tabs" aria-label={t("路線排序")}>
                <button className={sortMode === 'departure' ? 'active' : ''} type="button" onClick={() => setSortMode('departure')}>{t("出發")}</button>
                <button className={sortMode === 'arrival' ? 'active' : ''} type="button" onClick={() => setSortMode('arrival')}>{t("到達")}</button>
              </div>
            </div>)}
        </div>

        {editingJourney && (<div className="trip-edit-panel">
            <span className="trip-edit-icon" aria-hidden="true">↔</span>
            <span>
              <strong>{editLoading ? t("正在重建路線…") : t("編輯此路線")}</strong>
              <small>{editLoading ? t("正在搜尋受影響的連接並確認轉乘時間。") : t("展開下方列車以選擇替代班次或修改時間，完成後可預覽並儲存。")}</small>
            </span>
          </div>)}

        {!loading && !editingJourney && sortedJourneys.length > 0 && <JourneyOverview journeys={sortedJourneys} searchDate={lastSearch?.date ?? date}/>}

        <div className="status-region" role="status" aria-live="polite">
          {error && <div className="error-note"><span aria-hidden="true">!</span>{t(error)}</div>}
          {editMessage && !error && <div className="edit-note"><span aria-hidden="true">✓</span>{t(editMessage)}</div>}
        </div>

        {debugMode && (loading || debugRequests.length > 0) && <DebugRequestTable requests={debugRequests} onOpen={setSelectedDebugRequestId}/>}

        {loading ? (<div className="journey-skeletons" aria-label={t("正在載入路線")}>{Array.from({ length: normalizedSeedTripCount(seedTripCount) }, (_, index) => <div className="journey-skeleton" key={index}><span /><span /><span /><span /></div>)}</div>) : visibleJourneys.length ? (<div className="journey-list">
            {visibleJourneys.map((journey, index) => (<JourneyCard key={journey.id || `${journey.departure}-${journey.arrival}`} journey={journey} index={index} closeStations={resultCloseStations} eurostarMinutes={eurostarMinutes} searchDate={lastSearch?.date ?? date} focused={Boolean(editingJourney)} adjusting={editLoading || Boolean(trainPicker)} activeTrainAdjustment={activeTrainAdjustment} onAdjustTrain={(legIndex) => openTrainPicker(journey, legIndex)} onEditTrainTime={(legIndex, endpoint, value) => editTrainTime(journey, legIndex, endpoint, value)} onCheckSeatAvailability={(legIndex) => checkSeatForLeg(journey, legIndex)} saveAction={{
                    label: loadedContext ? t("套用變更") : t("加入行程"),
                    onClick: () => openSaveTrip(journey),
                    disabled: savingJourney,
                }}/>))}
            {!editingJourney && (<nav className="result-pager" aria-label={t("較早及較晚路線")}>
                <button type="button" onClick={() => changePage('earlier')} disabled={loading}><span aria-hidden="true">←</span> {t("較早列車")}</button>
                <span>{t("每頁最多顯示")} {visibleTripLimit} {t("條路線")}</span>
                <button type="button" onClick={() => changePage('later')} disabled={loading}>{t("較晚列車")} <span aria-hidden="true">→</span></button>
              </nav>)}
          </div>) : !error && (<div className="empty-results">
            <span className="empty-route" aria-hidden="true"><i /><i /><i /></span>
            <strong>{t("下一段鐵路旅程，從這裡開始。")}</strong>
            <p>{t("選擇車站、日期與時間，即可搜尋列車。")}</p>
          </div>)}
      </section>

      <footer className="site-footer"><span>Trip Record</span><p>{(lastSearch?.source ?? source) === 'eurail' ? t("時刻表資料來自 Eurail · 所有時間均為車站當地時間") : <>{t("路線資料來自")} <a href={TRANSITOUS_SOURCES_URL} target="_blank" rel="noopener noreferrer">{t("Transitous 及其資料來源")}</a>{t("；訂位及通行證資料來自 Eurail · 所有時間均為車站當地時間")}</>}</p></footer>

      {debugMode && selectedDebugRequest && (<DebugRequestModal request={selectedDebugRequest} closeStations={resultCloseStations} eurostarMinutes={eurostarMinutes} onClose={() => setSelectedDebugRequestId(null)}/>)}

      {trainPicker && (<TrainPickerModal picker={trainPicker} eurostarMinutes={eurostarMinutes} searchDate={lastSearch?.date ?? date} onClose={closeTrainPicker} onSelect={(alternative, direction) => applyTrainAdjustment(trainPicker.journey, trainPicker.trainIndex, alternative, direction)}/>)}

      {saveJourney && lastSearch && <RailSaveDialog payload={{ journey: saveJourney, origin: lastSearch.origin,
        destination: lastSearch.destination, vias: lastSearch.requestedVias, searchDate: lastSearch.date,
        settings: { minChangeTime: lastSearch.minChangeTime, maxChange: lastSearch.maxChange,
          closeStations, eurostarMinutes, excludeOutOfPass: lastSearch.excludeOutOfPass, londonOptimization,
          source: lastSearch.source, transitModes: lastSearch.transitModes, routingOptions: lastSearch.routingOptions } }}
        context={loadedContext} trips={storedTrips} settings={settings} onClose={() => setSaveJourney(null)}
        onSaved={savedJourney} onReload={() => { setSaveJourney(null); setReloadKey(previous => previous + 1); }} />}
      {loadedContext && <div className="rail-return"><button type="button" onClick={() => { setDirty(false); navigate('/'); }}>{t("返回行程列表")}</button></div>}
    </div>);
}
