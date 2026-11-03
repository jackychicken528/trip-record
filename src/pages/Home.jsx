import { t } from '@/lib/i18n.js';
import { useLanguage } from '@/lib/LanguageContext';
import db from '@/api/localDb';
import { lazy, Suspense, useState, useEffect, useLayoutEffect, useRef, useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';

import { GripHorizontal, Maximize2 } from 'lucide-react';
import { toast } from 'sonner';
import TripList from '../components/TripList';
import TripMap from '../components/TripMap';
import MapStylePicker from '../components/MapStylePicker';
import { getTripTransportType, isFutureTrip, isTripVisibleByListFilters, calcDurationMinutes, MAP_STYLES, resolveDefaultMapStyle } from '../lib/tripHelpers';
import { filterActiveTrips, filterTrashedTrips, isTripTrashed } from '../lib/trashTrips';
import TripDetail from '../components/TripDetail';
import { setTheme } from '../lib/theme';
import { useTheme } from '../lib/ThemeContext';
import { useAuth } from '../lib/AuthContext';
import {
  clampPanelWidth,
  getMapViewportInsets,
  getMobilePanelHeights,
  resolveMobilePanelSnap,
} from '../lib/responsiveLayout';
import IconButton from '../components/design/IconButton';
import LoadingState from '../components/design/LoadingState';
import { createTripAutoSaver } from '../lib/tripAutoSave';
import { useUnsavedChanges } from '../lib/UnsavedChangesContext';
import { useUkRailRealtime } from '../lib/useUkRailRealtime';

const TripForm = lazy(() => import('../components/TripForm'));
const TextImportModal = lazy(() => import('../components/TextImportModal'));
const DataPortalModal = lazy(() => import('../components/DataPortalModal'));
const TripGroupModal = lazy(() => import('../components/TripGroupModal'));
const TrashBinModal = lazy(() => import('../components/TrashBinModal'));

const createDefaultTripFilters = () => ({
  hiddenCategories: new Set(),
  dateFrom: '',
  dateTo: '',
});

function recordVersion(record) {
  if (!record) return '';
  const version = record.updated_date || record.created_date;
  return version
    ? `${record.id || ''}:${version}`
    : JSON.stringify(record);
}

function recordsVersion(records = []) {
  return records.map(recordVersion).sort().join('|');
}

function sharedPayloadVersion(payloads = []) {
  return payloads.map(payload => [
    payload.token,
    recordVersion(payload.share),
    recordsVersion(payload.trips),
    recordVersion(payload.group),
  ].join(':')).sort().join('|');
}

function makeSharedTrips(payloads) {
  return payloads.flatMap((payload) => {
    const groupLabel = payload.share?.group_name || t("共享行程");
    const virtualGroupName = `shared:${payload.token}:${groupLabel}`;
    return filterActiveTrips(payload.trips || []).map((trip) => ({
      ...trip,
      id: `shared-${payload.token}-${trip.id}`,
      _shared: true,
      _shareToken: payload.token,
      _sourceId: trip.id,
      _groupKey: virtualGroupName,
      _groupLabel: groupLabel,
      _shareOwner: payload.share?.owner_name || '',
      _sharedGroup: payload.group || null,
      trip_name: virtualGroupName,
    }));
  });
}

function decorateTripTransportIds(trip, settings) {
  const type = getTripTransportType(trip, settings);
  if (type.subtype?.id?.startsWith('orphan-')) return trip;
  return {
    ...trip,
    category_id: trip.category_id || type.subtype.id,
    main_category_id: trip.main_category_id || type.main.id,
  };
}

export default function Home() {
  useLanguage();
  const [searchParams, setSearchParams] = useSearchParams();
  const { resolvedTheme } = useTheme();
  const { user, isSessionVerified, checkUserAuth } = useAuth();
  const [cacheReady, setCacheReady] = useState(false);
  const [online, setOnline] = useState(navigator.onLine);
  const [syncClock, setSyncClock] = useState(Date.now);
  const [syncState, setSyncState] = useState({ owned: false, shares: false, lastSyncedAt: null });
  const snapshotRef = useRef({ owned: null, shares: null });
  const syncErrors = useRef({ owned: '', shares: '' });
  const mounted = useRef(true);
  const updatingDurations = useRef(false);
  const authRetryAt = useRef(Date.now());
  const { trackPendingSave } = useUnsavedChanges();
  const [trips, setTrips] = useState([]);
  const [trashedTrips, setTrashedTrips] = useState([]);
  const [settings, setSettings] = useState(null);
  const railRealtime = useUkRailRealtime(trips, settings);
  const displayTrips = useMemo(() => trips.map(trip => railRealtime[trip.id]
    ? { ...trip, _railRealtime: railRealtime[trip.id] } : trip), [trips, railRealtime]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [editTrip, setEditTrip] = useState(null);
  const [detailTrip, setDetailTrip] = useState(null);
  const [showForm, setShowForm] = useState(false);
  const inspectorSelectionRef = useRef(null);
  inspectorSelectionRef.current = { detailTrip, showForm };
  const dataRevisionRef = useRef(0);
  const autoSaverRef = useRef(null);
  const applySavedTrip = useCallback(savedTrip => {
    dataRevisionRef.current += 1;
    const owned = snapshotRef.current.owned;
    if (owned) {
      const exists = owned.trips.some(trip => trip.id === savedTrip.id);
      const updated = { ...owned, trips: exists ? owned.trips.map(trip => trip.id === savedTrip.id ? { ...trip, ...savedTrip } : trip) : [...owned.trips, savedTrip] };
      snapshotRef.current = { ...snapshotRef.current, owned: updated };
      void db.cache.writeOwned(user.id, updated);
    }
    if (isTripTrashed(savedTrip)) {
      setTrips(previous => previous.filter(trip => trip.id !== savedTrip.id));
      setTrashedTrips(previous => [...previous.filter(trip => trip.id !== savedTrip.id), savedTrip]);
      setDetailTrip(previous => previous?.id === savedTrip.id ? null : previous);
      return;
    }
    setTrips(previous => previous.some(trip => trip.id === savedTrip.id)
      ? previous.map(trip => trip.id === savedTrip.id ? { ...trip, ...savedTrip } : trip)
      : [...previous, savedTrip]);
    setDetailTrip(previous => previous?.id === savedTrip.id ? { ...previous, ...savedTrip } : previous);
    setEditTrip(previous => previous?.id === savedTrip.id ? { ...previous, ...savedTrip } : previous);
  }, [user.id]);
  if (!autoSaverRef.current) {
    autoSaverRef.current = createTripAutoSaver((id, updates) => db.entities.Trip.update(id, updates), {
      // Wait for a pause in typing so each keystroke does not save and redraw the list/map.
      delay: 1000,
      onSaved: applySavedTrip,
      onError: (error, id) => {
        toast.error(error.message || t("行程修改未能儲存，請重試。"), {
          id: `trip-save-${id}`,
          duration: Infinity,
          action: {
            label: t("重試儲存"),
            onClick: () => { trackPendingSave(autoSaverRef.current.retry(id)).then(() => toast.dismiss(`trip-save-${id}`)).catch(() => {}); },
          },
        });
      },
    });
  }
  const autoSaveTrip = useCallback((id, updates) => {
    dataRevisionRef.current += 1;
    return trackPendingSave(autoSaverRef.current.enqueue(id, updates)).then(savedTrip => {
      toast.dismiss(`trip-save-${id}`);
      return savedTrip;
    });
  }, [trackPendingSave]);
  const retryTripSave = useCallback(id => trackPendingSave(autoSaverRef.current.retry(id)).then(savedTrip => {
    toast.dismiss(`trip-save-${id}`);
    return savedTrip;
  }), [trackPendingSave]);
  const [panelWidth, setPanelWidth] = useState(() => {
    const stored = typeof window !== 'undefined' ? window.localStorage.getItem('trip-list-width') : null;
    return clampPanelWidth(stored || 400);
  });
  const dragging = useRef(false);
  const startX = useRef(0);
  const startW = useRef(0);
  const panelRef = useRef(null);
  const contentRef = useRef(null);
  const panelWidthRef = useRef(panelWidth);
  const settingsApplied = useRef(false);
  const loadingData = useRef(false);
  const tripVersionRef = useRef(null);
  const trashedVersionRef = useRef(null);
  const settingsVersionRef = useRef(null);
  // The saved default applies whenever Home opens; the map picker only changes this visit.
  const defaultMapStyleRef = useRef(null);
  const [mapStyle, setMapStyle] = useState(() => resolveDefaultMapStyle(null, resolvedTheme));
  const [showFuture, setShowFuture] = useState(true);
  const [now, setNow] = useState(Date.now);
  const [showTextImport, setShowTextImport] = useState(false);
  const [showDataPortal, setShowDataPortal] = useState(false);
  const [showTrashBin, setShowTrashBin] = useState(false);
  const [activeGroupName, setActiveGroupName] = useState(null);
  const [tripFilters, setTripFilters] = useState(createDefaultTripFilters);
  const [isMobile, setIsMobile] = useState(window.innerWidth < 768);
  const [viewportWidth, setViewportWidth] = useState(window.innerWidth);
  const [mobilePanelMode, setMobilePanelMode] = useState('half');
  const [contentHeight, setContentHeight] = useState(0);
  const [mobilePanelDragHeight, setMobilePanelDragHeight] = useState(null);
  const [mapResetSignal, setMapResetSignal] = useState(0);
  const mobilePanelDrag = useRef({ active: false, startY: 0, startHeight: 0, lastY: 0, lastTime: 0, velocity: 0, moved: false });

  useEffect(() => {
    const refreshTripStatus = () => {
      const currentTime = Date.now();
      // Keep list/map references stable until a trip actually changes sections.
      if (displayTrips.some(trip => isFutureTrip(trip, currentTime) !== isFutureTrip(trip, now))) {
        setNow(currentTime);
      }
    };
    refreshTripStatus();
    const interval = window.setInterval(refreshTripStatus, 1000);
    window.addEventListener('focus', refreshTripStatus);
    document.addEventListener('visibilitychange', refreshTripStatus);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('focus', refreshTripStatus);
      document.removeEventListener('visibilitychange', refreshTripStatus);
    };
  }, [displayTrips, now]);

  useEffect(() => {
    const handler = () => {
      setIsMobile(window.innerWidth < 768);
      setViewportWidth(window.innerWidth);
    };
    window.addEventListener('resize', handler);
    return () => window.removeEventListener('resize', handler);
  }, []);

  useLayoutEffect(() => {
    const content = contentRef.current;
    if (!content) return;
    // The shell already excludes iOS safe areas and navigation. Observe it so
    // inset changes also resize the panel without needing a window resize.
    const updateHeight = () => setContentHeight(content.clientHeight);
    updateHeight();
    const observer = new ResizeObserver(updateHeight);
    observer.observe(content);
    return () => observer.disconnect();
  }, [loading]);

  useEffect(() => {
    panelWidthRef.current = panelWidth;
    window.localStorage.setItem('trip-list-width', String(panelWidth));
  }, [panelWidth]);

  useEffect(() => {
    setMapStyle(resolveDefaultMapStyle(defaultMapStyleRef.current, resolvedTheme));
  }, [resolvedTheme]);

  const applySnapshot = useCallback((owned, shared, part = 'all') => {
    if (!owned) return;
    const activeSettings = owned.settings;
    const ownedTrips = filterActiveTrips(owned.trips);
    const sharePayloads = shared?.payloads || [];
    const sharedTrips = makeSharedTrips(sharePayloads);
    const nextTrips = [
      ...ownedTrips.map(trip => decorateTripTransportIds(trip, activeSettings)),
      ...sharedTrips.map(trip => decorateTripTransportIds(trip, activeSettings)),
    ];
    const nextTrashedTrips = filterTrashedTrips(owned.trips)
      .map(trip => decorateTripTransportIds(trip, activeSettings));
    const nextSettingsVersion = recordVersion(activeSettings);
    const nextTripsVersion = `${recordsVersion(ownedTrips)}::${recordsVersion(sharedTrips)}::${sharedPayloadVersion(sharePayloads)}::${nextSettingsVersion}`;
    const nextTrashedVersion = recordsVersion(nextTrashedTrips);

    // Polling still detects edits made in another tab, but unchanged records
    // keep their existing references so Leaflet and the list do not redraw.
    if (nextTripsVersion !== tripVersionRef.current) {
      tripVersionRef.current = nextTripsVersion;
      setTrips(previous => part === 'shares'
        ? [...previous.filter(trip => !trip._shared), ...nextTrips.filter(trip => trip._shared)]
        : nextTrips);
      setDetailTrip(prev => {
        if (!prev) return prev;
        if (part === 'shares' && !prev._shared) return prev;
        return nextTrips.find(t => t.id === prev.id) || null;
      });
      setEditTrip(prev => {
        if (!prev) return prev;
        if (part === 'shares') return prev;
        const synced = nextTrips.find(t => t.id === prev.id);
        if (!synced) {
          setShowForm(false);
          return null;
        }
        return synced;
      });
    }
    if (part !== 'shares' && nextTrashedVersion !== trashedVersionRef.current) {
      trashedVersionRef.current = nextTrashedVersion;
      setTrashedTrips(nextTrashedTrips);
    }

    if (part !== 'shares' && nextSettingsVersion !== settingsVersionRef.current) {
      settingsVersionRef.current = nextSettingsVersion;
      setSettings(activeSettings);
      const s = activeSettings;
      // Apply saved theme once; repeated server syncs should not reset a user's temporary map picker choice.
      if (s && !settingsApplied.current) {
        settingsApplied.current = true;
        defaultMapStyleRef.current = s.default_map_style || null;
        if (Object.hasOwn(MAP_STYLES, s.default_map_style || '')) setMapStyle(s.default_map_style);
        if (s.theme) {
          setTheme(s.theme);
        }
      }
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    mounted.current = true;
    let cancelled = false;
    const revision = dataRevisionRef.current;
    db.cache.readHome(user.id).then(snapshot => {
      if (cancelled || revision !== dataRevisionRef.current) return;
      snapshotRef.current = snapshot;
      applySnapshot(snapshot.owned, snapshot.shares);
      setSyncState({ owned: false, shares: false, lastSyncedAt: snapshot.owned?.syncedAt || null });
    }).finally(() => { if (!cancelled) setCacheReady(true); });
    return () => { cancelled = true; mounted.current = false; };
  }, [user.id, applySnapshot]);

  const loadData = useCallback(async () => {
    if (!cacheReady || !isSessionVerified || !navigator.onLine || loadingData.current || autoSaverRef.current.isPending()) return;
    loadingData.current = true;
    const revision = dataRevisionRef.current;
    const loadPart = async (part, request) => {
      try {
        const data = await request();
        if (!mounted.current || revision !== dataRevisionRef.current) return;
        snapshotRef.current = { ...snapshotRef.current, [part]: data };
        syncErrors.current[part] = '';
        setLoadError(Object.values(syncErrors.current).filter(Boolean).join(' '));
        applySnapshot(snapshotRef.current.owned, snapshotRef.current.shares, part);
        const times = [snapshotRef.current.owned?.syncedAt, snapshotRef.current.shares?.syncedAt].filter(Boolean);
        setSyncState(previous => ({ ...previous, [part]: true, lastSyncedAt: Math.min(...times) }));
        setSyncClock(Date.now());
        if (part === 'owned') void db.cache.writeOwned(user.id, data);
        else void db.cache.writeShares(user.id, data);

        // Maintenance must not hold up the first render. Let the next poll
        // collect these updates, preserving the existing edit revision guard.
        if (part === 'owned' && !updatingDurations.current) {
          const missing = filterActiveTrips(data.trips).filter(trip => !trip.duration_minutes && trip.departure_time && trip.arrival_time).slice(0, 10);
          updatingDurations.current = true;
          void (async () => {
            try {
              for (const trip of missing) {
                if (!mounted.current || revision !== dataRevisionRef.current || autoSaverRef.current.isPending()) break;
                const minutes = calcDurationMinutes(trip.departure_time, trip.departure_tz_offset, trip.arrival_time, trip.arrival_day_offset, trip.arrival_tz_offset);
                if (minutes) await db.entities.Trip.update(trip.id, { duration_minutes: minutes });
              }
            } catch (error) { console.warn('Could not update trip durations:', error); }
            finally { updatingDurations.current = false; }
          })();
        }
      } catch (error) {
        if (!mounted.current || revision !== dataRevisionRef.current) return;
        syncErrors.current[part] = part === 'shares' ? t("無法更新共享行程。") : t("暫時無法同步行程資料。");
        setLoadError(Object.values(syncErrors.current).filter(Boolean).join(' '));
        setSyncState(previous => ({ ...previous, [part]: false }));
        if (error.status === 401 || error.status === 403) void checkUserAuth();
      }
    };
    try {
      await Promise.all([loadPart('owned', () => db.home.listOwned()), loadPart('shares', () => db.home.listShares())]);
    } finally {
      loadingData.current = false;
      if (mounted.current) setLoading(false);
    }
  }, [applySnapshot, cacheReady, checkUserAuth, isSessionVerified, user.id]);

  useEffect(() => {
    if (cacheReady && !isSessionVerified) setLoading(false);
    loadData();
    const syncVisibleData = () => {
      if (document.hidden) return;
      setSyncClock(Date.now());
      if (!isSessionVerified && navigator.onLine && Date.now() - authRetryAt.current > 15000) {
        authRetryAt.current = Date.now();
        void checkUserAuth();
      } else loadData();
    };
    const updateConnection = () => {
      setOnline(navigator.onLine);
      setSyncClock(Date.now());
      if (navigator.onLine && !isSessionVerified) void checkUserAuth();
      else syncVisibleData();
    };
    const interval = window.setInterval(syncVisibleData, 3000);
    window.addEventListener('focus', syncVisibleData);
    window.addEventListener('online', updateConnection);
    window.addEventListener('offline', updateConnection);
    document.addEventListener('visibilitychange', syncVisibleData);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('focus', syncVisibleData);
      window.removeEventListener('online', updateConnection);
      window.removeEventListener('offline', updateConnection);
      document.removeEventListener('visibilitychange', syncVisibleData);
    };
  }, [cacheReady, checkUserAuth, isSessionVerified, loadData]);

  const retrySync = useCallback(() => {
    if (!isSessionVerified) void checkUserAuth();
    else void loadData();
  }, [checkUserAuth, isSessionVerified, loadData]);
  const readOnly = !isSessionVerified || !online;
  const dataStale = !online || !isSessionVerified || !syncState.owned || !syncState.shares
    || !syncState.lastSyncedAt || syncClock - syncState.lastSyncedAt > 30000;

  const handleMouseDown = useCallback((e) => {
    dragging.current = true;
    startX.current = e.clientX;
    startW.current = panelWidth;
    panelRef.current?.style.setProperty('transition', 'none');
    const onMove = (ev) => {
      if (!dragging.current) return;
      const delta = ev.clientX - startX.current;
      const nextWidth = clampPanelWidth(startW.current + delta);
      panelWidthRef.current = nextWidth;
      panelRef.current?.style.setProperty('width', `${nextWidth}px`);
      panelRef.current?.parentElement?.style.setProperty('--trip-panel-width', `${nextWidth}px`);
    };
    const onUp = () => {
      dragging.current = false;
      setPanelWidth(panelWidthRef.current);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  }, [panelWidth]);

  const mobilePanelHeights = getMobilePanelHeights(contentHeight);
  const mobilePanelHeight = mobilePanelDragHeight ?? mobilePanelHeights[mobilePanelMode];

  const handleMobilePanelPointerDown = useCallback((e) => {
    if (!isMobile) return;
    const startHeight = getMobilePanelHeights(contentRef.current.clientHeight)[mobilePanelMode];
    mobilePanelDrag.current = {
      active: true,
      startY: e.clientY,
      startHeight,
      lastY: e.clientY,
      lastTime: performance.now(),
      velocity: 0,
      moved: false,
    };
    setMobilePanelDragHeight(startHeight);
    panelRef.current?.style.setProperty('height', `${startHeight}px`);
    e.currentTarget.setPointerCapture?.(e.pointerId);
  }, [isMobile, mobilePanelMode]);

  const handleMobilePanelPointerMove = useCallback((e) => {
    if (!mobilePanelDrag.current.active) return;
    const dragState = mobilePanelDrag.current;
    const heights = getMobilePanelHeights(contentRef.current.clientHeight);
    const nextHeight = Math.min(heights.full, Math.max(heights.hidden, dragState.startHeight + (dragState.startY - e.clientY)));
    const now = performance.now();
    const elapsed = Math.max(1, now - dragState.lastTime);
    dragState.velocity = ((e.clientY - dragState.lastY) / elapsed) * 1000;
    dragState.lastY = e.clientY;
    dragState.lastTime = now;
    dragState.moved = dragState.moved || Math.abs(e.clientY - dragState.startY) > 4;
    panelRef.current?.style.setProperty('height', `${nextHeight}px`);
  }, []);

  const handleMobilePanelPointerUp = useCallback((e) => {
    if (!mobilePanelDrag.current.active) return;
    const dragState = mobilePanelDrag.current;
    dragState.active = false;
    const heights = getMobilePanelHeights(contentRef.current.clientHeight);
    if (!dragState.moved) {
      setMobilePanelMode(current => current === 'hidden' ? 'half' : current === 'half' ? 'full' : 'half');
      setMobilePanelDragHeight(null);
      return;
    }
    const nextHeight = Math.min(heights.full, Math.max(heights.hidden, dragState.startHeight + (dragState.startY - e.clientY)));
    setMobilePanelMode(resolveMobilePanelSnap({
      height: nextHeight,
      velocity: dragState.velocity,
      viewportHeight: contentRef.current.clientHeight,
    }));
    setMobilePanelDragHeight(null);
  }, []);

  const handleSave = useCallback((savedTrip) => {
    if (savedTrip?.id) applySavedTrip(savedTrip);
    setShowForm(false);
    setEditTrip(null);
    loadData();
    // If a past trip was saved while viewing future list, switch to past
    if (savedTrip && !isFutureTrip(savedTrip)) setShowFuture(false);
  }, [applySavedTrip, loadData]);

  const handleTripClick = useCallback((trip) => {
    setShowForm(false);
    setEditTrip(null);
    setDetailTrip(trip);
  }, []);

  useEffect(() => {
    const tripId = searchParams.get('trip');
    if (loading || loadError || !tripId) return;
    const trip = trips.find(item => item.id === tripId);
    if (trip) {
      handleTripClick(trip);
      setShowFuture(isFutureTrip(trip));
      if (isMobile) setMobilePanelMode('half');
    } else toast.error(t("此行程不存在或已移至垃圾桶。"));
    const next = new URLSearchParams(searchParams);
    next.delete('trip');
    setSearchParams(next, { replace: true });
  }, [loading, loadError, trips, searchParams, setSearchParams, handleTripClick, isMobile]);

  const handleMapTripClick = useCallback((trip) => {
    setShowForm(false);
    setEditTrip(null);
    setDetailTrip(trip);
    if (isMobile) setMobilePanelMode('half');
  }, [isMobile]);

  const handleAddTrip = useCallback(() => {
    setDetailTrip(null);
    setEditTrip(null);
    setShowForm(true);
  }, []);

  const handleFitAllTrips = useCallback(() => {
    setDetailTrip(null);
    setMapResetSignal(signal => signal + 1);
  }, []);

  const openTextImport = useCallback(() => setShowTextImport(true), []);
  const openDataPortal = useCallback(() => setShowDataPortal(true), []);
  const openTrashBin = useCallback(() => setShowTrashBin(true), []);
  const closeTextImport = useCallback(() => setShowTextImport(false), []);
  const closeDataPortal = useCallback(() => setShowDataPortal(false), []);
  const closeTrashBin = useCallback(() => setShowTrashBin(false), []);
  const closeGroupModal = useCallback(() => setActiveGroupName(null), []);
  const closeInspector = useCallback(() => {
    setShowForm(false);
    setEditTrip(null);
    setDetailTrip(null);
  }, []);
  const editDetailTrip = useCallback((trip) => {
    if (trip._shared) return;
    setEditTrip(trip);
    setShowForm(true);
  }, []);
  const copiedDetailTrip = useCallback((copiedTrip, sourceId) => {
    applySavedTrip(copiedTrip);
    toast.success(t("已複製行程，可直接修改副本。"));
    const selection = inspectorSelectionRef.current;
    if (selection.showForm || selection.detailTrip?.id !== sourceId) return;
    setShowFuture(isFutureTrip(copiedTrip));
    setDetailTrip(null);
    setEditTrip(copiedTrip);
    setShowForm(true);
  }, [applySavedTrip]);
  const deleteDetailTrip = useCallback(() => {
    setDetailTrip(null);
    loadData();
  }, [loadData]);
  const savedRailTrips = useCallback((result, sourceId) => {
    dataRevisionRef.current += 1;
    const removed = new Set(result.trashedTripIds);
    const saved = new Set(result.trips.map(trip => trip.id));
    setTrips(previous => [...previous.filter(trip => !removed.has(trip.id) && !saved.has(trip.id)), ...result.trips]);
    setTrashedTrips(previous => [...previous, ...trips.filter(trip => removed.has(trip.id))
      .map(trip => ({ ...trip, trashed_at: result.journey.updated_date, updated_date: result.journey.updated_date }))]);
    const source = trips.find(trip => trip.id === sourceId);
    const selected = result.trips.find(trip => trip.id === sourceId)
      || result.trips.find(trip => source?.departure_station_id && source?.arrival_station_id
        ? trip.departure_station_id === source.departure_station_id && trip.arrival_station_id === source.arrival_station_id
        : trip.departure_station === source?.departure_station && trip.arrival_station === source?.arrival_station)
      || result.trips[0];
    setShowFuture(isFutureTrip(selected));
    setDetailTrip(selected);
    toast.success(t("已更新列車行程。"));
  }, [trips]);
  const importedText = useCallback(() => {
    setShowTextImport(false);
    loadData();
  }, [loadData]);
  const importedDataPortal = useCallback(() => {
    loadData();
  }, [loadData]);

  const mapTrips = useMemo(() => displayTrips
    .filter(t => showFuture ? isFutureTrip(t, now) : !isFutureTrip(t, now))
    .filter(t => isTripVisibleByListFilters(t, tripFilters, settings)), [displayTrips, now, settings, showFuture, tripFilters]);
  const inspectorOpen = Boolean(detailTrip || showForm);
  const inspectorWidth = inspectorOpen ? (showForm ? 520 : 440) : 0;
  const inspectorAdjacent = !isMobile && inspectorOpen && viewportWidth >= 1280;
  const mapViewportInsets = useMemo(() => getMapViewportInsets({
    isMobile,
    panelWidth,
    mobilePanelHeight,
    inspectorWidth: isMobile ? 0 : inspectorWidth,
    inspectorSide: inspectorAdjacent ? 'left' : 'right',
  }), [inspectorAdjacent, inspectorWidth, isMobile, mobilePanelHeight, panelWidth]);

  if (loading) {
    return <LoadingState label={t("正在整理你的行程…")} />;
  }

  const shellStyle = /** @type {import('react').CSSProperties} */ ({
    '--trip-panel-width': `${panelWidth}px`,
  });
  const panelStyle = /** @type {import('react').CSSProperties} */ ({
    ...(isMobile
      ? { height: `${mobilePanelHeight}px`, maxHeight: 'calc(100% - 12px)' }
      : { width: `${panelWidth}px`, height: '100%' }),
    transition: dragging.current || mobilePanelDragHeight !== null
      ? 'none'
      : 'height 220ms cubic-bezier(0.2, 0.8, 0.2, 1), width 220ms cubic-bezier(0.2, 0.8, 0.2, 1)',
  });

  return (
    <div ref={contentRef} className="absolute inset-0 overflow-hidden bg-app-bg" style={shellStyle}>
      {/* Map — always rendered so Leaflet can initialize correctly; panel covers it on mobile */}
      <div className="absolute inset-0 z-0">
        <TripMap
          trips={mapTrips}
          settings={settings}
          mapStyle={mapStyle}
          focusedTrip={detailTrip || editTrip}
          resetSignal={mapResetSignal}
          onTripClick={handleMapTripClick}
          viewportInsets={mapViewportInsets}
        />
      </div>

      {/* Map controls top-right */}
      <div
        className="app-glass absolute right-3 top-3 z-30 flex gap-0.5 rounded-2xl p-1 shadow-lg sm:right-4 sm:top-4"
        aria-label={t("地圖控制")}
      >
        <MapStylePicker value={mapStyle} onChange={setMapStyle} />
        <IconButton label={t("縮放至全部行程")} onClick={handleFitAllTrips}>
          <Maximize2 className="h-[18px] w-[18px]" aria-hidden="true" />
        </IconButton>
      </div>

      {/* Trip list panel */}
      <section
        ref={panelRef}
        aria-label={t("行程列表")}
        className="app-glass absolute bottom-0 left-0 right-0 z-20 flex flex-col overflow-visible rounded-t-[22px] border-x-0 border-b-0 md:inset-y-0 md:right-auto md:rounded-none md:border-y-0 md:border-l-0 md:bg-app-panel"
        style={panelStyle}
      >
        <button
          type="button"
          onPointerDown={handleMobilePanelPointerDown}
          onPointerMove={handleMobilePanelPointerMove}
          onPointerUp={handleMobilePanelPointerUp}
          onPointerCancel={handleMobilePanelPointerUp}
          className="flex h-11 flex-shrink-0 touch-none items-center justify-center text-app-tertiary md:hidden"
          aria-label={t("拖曳或點按調整行程列表高度")}
          aria-expanded={mobilePanelMode === 'full'}
        >
          <GripHorizontal className="h-5 w-8" aria-hidden="true" />
        </button>
        {/* Resize handle */}
        <div
          onMouseDown={handleMouseDown}
          onKeyDown={event => {
            if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
              event.preventDefault();
              setPanelWidth(width => clampPanelWidth(width + (event.key === 'ArrowRight' ? 16 : -16)));
            }
          }}
          role="separator"
          aria-label={t("調整行程列表寬度")}
          aria-orientation="vertical"
          aria-valuemin={340}
          aria-valuemax={520}
          aria-valuenow={Math.round(panelWidth)}
          tabIndex={0}
          className="group absolute bottom-0 left-full top-0 z-30 hidden w-3 cursor-col-resize items-center justify-center md:flex"
          title={t("拖曳調整列表寬度")}
        >
          <div className="h-14 w-1 rounded-full bg-app-separator/50 transition-colors group-hover:bg-app-accent/80 group-focus:bg-app-accent/80" />
        </div>
        <div className={`min-h-0 flex-1 overflow-hidden flex-col ${mobilePanelMode === 'hidden' ? 'hidden' : 'flex'}`}>
          <TripList
            trips={displayTrips}
            now={now}
            settings={settings}
            onTripClick={handleTripClick}
            onAddTrip={handleAddTrip}
            showFuture={showFuture}
            onToggle={setShowFuture}
            filters={tripFilters}
            onFiltersChange={setTripFilters}
            onDeleted={loadData}
            onAutoSaveTrip={autoSaveTrip}
            onRetryTripSave={retryTripSave}
            onGroupClick={setActiveGroupName}
            trashedCount={trashedTrips.length}
            onOpenTrash={openTrashBin}
            onOpenTextImport={openTextImport}
            onOpenDataPortal={openDataPortal}
            focusedTripId={detailTrip?.id || editTrip?.id || null}
            syncError={loadError || (!online ? t("目前離線，顯示裝置儲存的資料。") : '')}
            dataStale={dataStale}
            lastSyncedAt={syncState.lastSyncedAt}
            readOnly={readOnly}
            onRetry={retrySync}
          />
        </div>
      </section>

      {inspectorOpen && (
          <aside
            key={showForm ? `form-${editTrip?.id || 'new'}` : `detail-${detailTrip?.id}`}
            className="absolute inset-0 z-40 overflow-hidden bg-app-panel shadow-2xl md:bottom-0 md:left-[var(--trip-panel-width)] md:right-0 md:top-0 xl:bottom-3 xl:left-[calc(var(--trip-panel-width)+12px)] xl:right-auto xl:top-3 xl:w-[520px] xl:rounded-2xl xl:border xl:border-app-separator/35"
            aria-label={showForm ? (editTrip ? t("編輯行程") : t("新增行程")) : t("行程詳情")}
          >
            {detailTrip && !showForm && (
              <TripDetail
                trip={{ ...detailTrip, _railRealtime: railRealtime[detailTrip.id] }}
                settings={settings}
                onClose={closeInspector}
                onEdit={editDetailTrip}
                onDelete={deleteDetailTrip}
                onCopied={copiedDetailTrip}
                onRailSaved={savedRailTrips}
                readOnly={readOnly}
                inline
              />
            )}
            {showForm && (
              <Suspense fallback={<LoadingState label={t("正在載入表單…")} />}>
                <TripForm
                  trip={editTrip}
                  settings={settings}
                  trips={trips}
                  onClose={closeInspector}
                  onSave={handleSave}
                  onAutoSave={autoSaveTrip}
                  onRetrySave={retryTripSave}
                  inline
                />
              </Suspense>
            )}
          </aside>
        )}

      {showTextImport && (
        <Suspense fallback={null}>
          <TextImportModal existingTrips={trips} onClose={closeTextImport} onImported={importedText} />
        </Suspense>
      )}

      {showDataPortal && (
        <Suspense fallback={null}>
          <DataPortalModal existingTrips={trips} onClose={closeDataPortal} onImported={importedDataPortal} />
        </Suspense>
      )}

      {showTrashBin && (
        <Suspense fallback={null}>
          <TrashBinModal
            trips={trashedTrips}
            settings={settings}
            onClose={closeTrashBin}
            onChanged={loadData}
          />
        </Suspense>
      )}

      {activeGroupName && (
        <Suspense fallback={null}>
          <TripGroupModal
            groupName={activeGroupName}
            trips={displayTrips}
            settings={settings}
            onClose={closeGroupModal}
          />
        </Suspense>
      )}
    </div>
  );
}
