import db from '@/api/localDb';
import { useState, useEffect, useRef, useCallback } from 'react';
import { Link } from 'react-router-dom';

import { BarChart3, Maximize2, Settings, Trash2 } from 'lucide-react';
import TripList from '../components/TripList';
import TripMap from '../components/TripMap';
import TripForm from '../components/TripForm';
import MapStylePicker from '../components/MapStylePicker';
import MapFilter from '../components/MapFilter';
import TextImportModal from '../components/TextImportModal';
import DataPortalModal from '../components/DataPortalModal';
import TripGroupModal from '../components/TripGroupModal';
import TrashBinModal from '../components/TrashBinModal';
import { isFutureTrip, calcDurationMinutes } from '../lib/tripHelpers';
import { filterActiveTrips, filterTrashedTrips } from '../lib/trashTrips';
import TripDetail from '../components/TripDetail';
import { getTheme, setTheme } from '../lib/theme';

function makeSharedTrips(payloads) {
  return payloads.flatMap((payload) => {
    const groupLabel = payload.share?.group_name || '共享行程';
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

export default function Home() {
  const [trips, setTrips] = useState([]);
  const [trashedTrips, setTrashedTrips] = useState([]);
  const [settings, setSettings] = useState(null);
  const [loading, setLoading] = useState(true);
  const [editTrip, setEditTrip] = useState(null);
  const [detailTrip, setDetailTrip] = useState(null);
  const [showForm, setShowForm] = useState(false);
  const [panelWidth, setPanelWidth] = useState(400);
  const dragging = useRef(false);
  const startX = useRef(0);
  const startW = useRef(0);
  const settingsApplied = useRef(false);
  const loadingData = useRef(false);
  const [mapStyle, setMapStyle] = useState('dark');
  const [showFuture, setShowFuture] = useState(true);
  const [showTextImport, setShowTextImport] = useState(false);
  const [showDataPortal, setShowDataPortal] = useState(false);
  const [showTrashBin, setShowTrashBin] = useState(false);
  const [activeGroupName, setActiveGroupName] = useState(null);
  const [theme, setThemeState] = useState(getTheme);
  const [hiddenCategories, setHiddenCategories] = useState(new Set());
  const [isMobile, setIsMobile] = useState(window.innerWidth < 768);
  const [mobilePanelMode, setMobilePanelMode] = useState('half');
  const [mapResetSignal, setMapResetSignal] = useState(0);
  const mobilePanelDrag = useRef({ active: false, startY: 0, startHeight: 0 });

  useEffect(() => {
    const handler = () => setIsMobile(window.innerWidth < 768);
    window.addEventListener('resize', handler);
    return () => window.removeEventListener('resize', handler);
  }, []);

  const loadData = useCallback(async () => {
    if (loadingData.current) return;
    loadingData.current = true;
    try {
      const [tripsData, settingsData] = await Promise.all([
        db.entities.Trip.list('-date'),
        db.entities.TripSettings.list('-created_date', 1),
      ]);
      const sharePayloads = await db.shares.listJoinedSharePayloads();
      let ownedTrips = filterActiveTrips(tripsData);
      setTrashedTrips(filterTrashedTrips(tripsData));
      // Auto-calculate missing durations (sequential, max 10 per load to avoid rate limits)
      const toUpdate = ownedTrips.filter(t =>
        !t.duration_minutes && t.departure_time && t.arrival_time
      ).slice(0, 10);
      if (toUpdate.length > 0) {
        for (const t of toUpdate) {
          const mins = calcDurationMinutes(
            t.departure_time, t.departure_tz_offset,
            t.arrival_time, t.arrival_day_offset, t.arrival_tz_offset
        );
          if (mins) await db.entities.Trip.update(t.id, { duration_minutes: mins });
        }
        const refreshedTrips = await db.entities.Trip.list('-date');
        ownedTrips = filterActiveTrips(refreshedTrips);
        setTrashedTrips(filterTrashedTrips(refreshedTrips));
      }
      const nextTrips = [...ownedTrips, ...makeSharedTrips(sharePayloads)];

      setTrips(nextTrips);
      setDetailTrip(prev => {
        if (!prev) return prev;
        return nextTrips.find(t => t.id === prev.id) || null;
      });
      setEditTrip(prev => {
        if (!prev) return prev;
        const synced = nextTrips.find(t => t.id === prev.id);
        if (!synced) {
          setShowForm(false);
          return null;
        }
        return synced;
      });

      if (settingsData.length > 0) {
        setSettings(settingsData[0]);
        const s = settingsData[0];
        // Apply saved theme once; repeated server syncs should not reset a user's temporary map picker choice.
        if (!settingsApplied.current) {
          settingsApplied.current = true;
          if (s.theme) {
            setTheme(s.theme);
            setThemeState(s.theme);
            setMapStyle(s.theme === 'light' ? 'plain' : (s.map_style || 'dark'));
          } else if (s.map_style) {
            setMapStyle(s.map_style);
          }
        }
      }
    } catch (error) {
      console.error('Failed to sync trip data:', error);
    } finally {
      loadingData.current = false;
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();

    const syncVisibleData = () => {
      if (!document.hidden) loadData();
    };
    const interval = window.setInterval(syncVisibleData, 3000);
    window.addEventListener('focus', syncVisibleData);
    document.addEventListener('visibilitychange', syncVisibleData);

    return () => {
      window.clearInterval(interval);
      window.removeEventListener('focus', syncVisibleData);
      document.removeEventListener('visibilitychange', syncVisibleData);
    };
  }, [loadData]);

  const handleMouseDown = useCallback((e) => {
    dragging.current = true;
    startX.current = e.clientX;
    startW.current = panelWidth;
    const onMove = (ev) => {
      if (!dragging.current) return;
      const delta = ev.clientX - startX.current;
      setPanelWidth(Math.min(640, Math.max(280, startW.current + delta)));
    };
    const onUp = () => { dragging.current = false; window.removeEventListener('mousemove', onMove); window.removeEventListener('mouseup', onUp); };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  }, [panelWidth]);

  const mobilePanelHeight = {
    full: '100dvh',
    half: '55dvh',
    hidden: '18px',
  }[mobilePanelMode];

  const handleMobilePanelPointerDown = useCallback((e) => {
    if (!isMobile) return;
    const heightMap = {
      full: window.innerHeight,
      half: window.innerHeight * 0.55,
      hidden: 18,
    };
    mobilePanelDrag.current = {
      active: true,
      startY: e.clientY,
      startHeight: heightMap[mobilePanelMode],
    };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  }, [isMobile, mobilePanelMode]);

  const resolveMobilePanelMode = useCallback((height) => {
    const fullCutoff = window.innerHeight * 0.72;
    const hiddenCutoff = window.innerHeight * 0.28;
    if (height >= fullCutoff) return 'full';
    if (height <= hiddenCutoff) return 'hidden';
    return 'half';
  }, []);

  const handleMobilePanelPointerMove = useCallback((e) => {
    if (!mobilePanelDrag.current.active) return;
    const { startY, startHeight } = mobilePanelDrag.current;
    setMobilePanelMode(resolveMobilePanelMode(startHeight + (startY - e.clientY)));
  }, [resolveMobilePanelMode]);

  const handleMobilePanelPointerUp = useCallback((e) => {
    if (!mobilePanelDrag.current.active) return;
    const { startY, startHeight } = mobilePanelDrag.current;
    mobilePanelDrag.current.active = false;
    const nextHeight = startHeight + (startY - e.clientY);
    setMobilePanelMode(resolveMobilePanelMode(nextHeight));
  }, [resolveMobilePanelMode]);

  const handleSave = (savedDate) => {
    setShowForm(false);
    setEditTrip(null);
    loadData();
    // If a past trip was saved while viewing future list, switch to past
    if (savedDate) {
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      if (new Date(savedDate) < today) setShowFuture(false);
    }
  };

  const handleTripClick = (trip) => {
    setDetailTrip(trip);
  };

  const handleMapTripClick = (trip) => {
    setShowForm(false);
    setEditTrip(null);
    setDetailTrip(trip);
    if (isMobile) setMobilePanelMode('half');
  };

  const handleAddTrip = () => {
    setEditTrip(null);
    setShowForm(true);
  };

  const handleFitAllTrips = () => {
    setDetailTrip(null);
    setMapResetSignal(signal => signal + 1);
  };

  const allCategories = [...new Set(trips.map(t => t.category).filter(Boolean))];
  const mapTrips = trips
    .filter(t => showFuture ? isFutureTrip(t) : !isFutureTrip(t))
    .filter(t => !hiddenCategories.has(t.category));

  if (loading) {
    return (
      <div className="fixed inset-0 bg-app-bg flex items-center justify-center">
        <div className="w-8 h-8 border-4 border-app-fg/20 border-t-blue-500 rounded-full animate-spin" />
      </div>
    );
  }

  return (
    <div className="fixed inset-0 bg-app-bg flex">
      {/* Map — always rendered so Leaflet can initialize correctly; panel covers it on mobile */}
      <div className="absolute inset-0 z-0">
        <TripMap
          trips={mapTrips}
          settings={settings}
          mapStyle={mapStyle}
          focusedTrip={detailTrip || editTrip}
          resetSignal={mapResetSignal}
          onTripClick={handleMapTripClick}
        />
      </div>

      {/* Map controls top-right */}
      <div className="absolute top-4 right-4 z-10 flex flex-col gap-2">
        <MapStylePicker value={mapStyle} onChange={setMapStyle} />
        <MapFilter categories={allCategories} hiddenCategories={hiddenCategories} onChange={setHiddenCategories} settings={settings} />
        <button onClick={handleFitAllTrips}
          className="bg-app-panel border border-app-fg/20 rounded-lg p-2 text-app-fg/60 hover:text-app-fg transition-colors shadow" title="縮放至全部行程">
          <Maximize2 className="w-4 h-4" />
        </button>

        <Link to="/dashboard" className="bg-app-panel border border-app-fg/20 rounded-lg p-2 text-app-fg/60 hover:text-app-fg transition-colors shadow">
          <BarChart3 className="w-4 h-4" />
        </Link>
        <Link to="/settings" className="bg-app-panel border border-app-fg/20 rounded-lg p-2 text-app-fg/60 hover:text-app-fg transition-colors shadow">
          <Settings className="w-4 h-4" />
        </Link>
        <button onClick={() => setShowTrashBin(true)}
          className="relative bg-app-panel border border-app-fg/20 rounded-lg p-2 text-app-fg/60 hover:text-app-fg transition-colors shadow" title="垃圾桶">
          <Trash2 className="w-4 h-4" />
          {trashedTrips.length > 0 && (
            <span className="absolute -top-1.5 -right-1.5 min-w-4 h-4 px-1 rounded-full bg-red-500 text-white text-[10px] leading-4 text-center">
              {trashedTrips.length > 99 ? '99+' : trashedTrips.length}
            </span>
          )}
        </button>
        <button onClick={() => setShowTextImport(true)}
          className="bg-app-panel border border-app-fg/20 rounded-lg p-2 text-app-fg/60 hover:text-app-fg transition-colors shadow" title="文字匯入">
          <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" /></svg>
        </button>
        <button onClick={() => setShowDataPortal(true)}
          className="bg-app-panel border border-app-fg/20 rounded-lg p-2 text-app-fg/60 hover:text-app-fg transition-colors shadow" title="匯出/匯入">
          <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12" /></svg>
        </button>
      </div>

      {/* Trip list panel */}
      <div
        className={`
          fixed bottom-0 left-0 right-0 z-20 bg-app-panel border-t border-app-fg/10 flex flex-col
          md:relative md:border-t-0 md:border-r md:z-10 md:flex-shrink-0
        `}
        style={isMobile ? { height: mobilePanelHeight } : { width: '100%', maxWidth: panelWidth + 'px' }}
      >
        <div
          onPointerDown={handleMobilePanelPointerDown}
          onPointerMove={handleMobilePanelPointerMove}
          onPointerUp={handleMobilePanelPointerUp}
          onPointerCancel={handleMobilePanelPointerUp}
          className="h-[18px] flex-shrink-0 cursor-row-resize touch-none items-center justify-center md:hidden flex"
          title="拖曳調整列表高度"
        >
          <div className="h-1 w-12 rounded-full bg-app-fg/25" />
        </div>
        {/* Resize handle */}
        <div
          onMouseDown={handleMouseDown}
          className="absolute -right-2 top-0 bottom-0 w-4 cursor-col-resize z-30 hidden md:flex items-center justify-center group"
          title="拖曳調整列表寬度"
        >
          <div className="w-1 h-14 bg-app-fg/15 group-hover:bg-blue-500/70 rounded-full transition-colors" />
        </div>
        <div className={`flex-1 overflow-hidden flex-col ${mobilePanelMode === 'hidden' || showForm || detailTrip ? 'hidden' : 'flex'}`}>
          <TripList
            trips={trips}
            settings={settings}
            onTripClick={handleTripClick}
            onAddTrip={handleAddTrip}
            showFuture={showFuture}
            onToggle={setShowFuture}
            onDeleted={loadData}
            onGroupClick={setActiveGroupName}
          />
        </div>

        {/* Inline trip detail */}
        {mobilePanelMode !== 'hidden' && detailTrip && !showForm && (
          <div className="flex-1 overflow-hidden flex flex-col">
            <TripDetail
              trip={detailTrip}
              settings={settings}
              onClose={() => setDetailTrip(null)}
              onEdit={(t) => { setDetailTrip(null); setEditTrip(t); setShowForm(true); }}
              onDelete={() => { setDetailTrip(null); loadData(); }}
              inline
            />
          </div>
        )}

        {/* Inline edit/add form */}
        {mobilePanelMode !== 'hidden' && showForm && (
          <div className="flex-1 overflow-hidden flex flex-col">
            <TripForm
              trip={editTrip}
              settings={settings}
              trips={trips}
              onClose={() => { setShowForm(false); setEditTrip(null); }}
              onSave={handleSave}
              inline
            />
          </div>
        )}
      </div>

      {showTextImport && (
        <TextImportModal existingTrips={trips} onClose={() => setShowTextImport(false)} onImported={() => { setShowTextImport(false); loadData(); }} />
      )}

      {showDataPortal && (
        <DataPortalModal existingTrips={trips} onClose={() => setShowDataPortal(false)} onImported={() => { loadData(); }} />
      )}

      {showTrashBin && (
        <TrashBinModal
          trips={trashedTrips}
          settings={settings}
          onClose={() => setShowTrashBin(false)}
          onChanged={loadData}
        />
      )}

      {activeGroupName && (
        <TripGroupModal
          groupName={activeGroupName}
          trips={trips}
          settings={settings}
          onClose={() => setActiveGroupName(null)}
        />
      )}
    </div>
  );
}
