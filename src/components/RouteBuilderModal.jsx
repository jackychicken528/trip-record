import { t } from '@/lib/i18n.js';
import { useLanguage } from '@/lib/LanguageContext';
import { useMemo, useState, useEffect, useRef } from 'react';
import { MapContainer, TileLayer, CircleMarker, Marker, Polyline, useMap, useMapEvents } from 'react-leaflet';
import L from 'leaflet';
import { Car, LoaderCircle, MapPin, PencilLine, Search, TrainFront, Trash2, Undo2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  ROUTE_MODES,
  calculateRouteDistanceKm,
  createRouteGeoJSON,
  fetchGeneratedRoute,
  findViaInsertionIndex,
  normalizeLatLng,
  searchOsmPlaces,
} from '../lib/routeBuilder';
import ResponsiveTaskSurface from './design/ResponsiveTaskSurface';

const MODE_ICONS = {
  road: Car,
  train: TrainFront,
  custom: PencilLine,
};

const VIA_ICON = L.divIcon({
  className: '',
  html: '<div style="width:18px;height:18px;border-radius:50%;background:#f59e0b;border:3px solid white;box-shadow:0 1px 5px rgba(0,0,0,.65);cursor:grab"></div>',
  iconSize: [18, 18],
  iconAnchor: [9, 9],
});

function createEndpointIcon(color, label) {
  return L.divIcon({
    className: '',
    html: `<div style="width:22px;height:22px;border-radius:50%;background:${color};border:3px solid white;box-shadow:0 1px 6px rgba(0,0,0,.7);color:white;font:700 10px/16px sans-serif;text-align:center;cursor:grab">${t(label)}</div>`,
    iconSize: [22, 22],
    iconAnchor: [11, 11],
  });
}

const START_ICON = createEndpointIcon('#22c55e', 'S');
const END_ICON = createEndpointIcon('#ef4444', 'E');

function DraggableRouteLine({ positions, disabled, suppressMapClickRef, onDraftPoint, onDropPoint }) {
  useLanguage();
  const map = useMap();
  const activeDrag = useRef(null);

  const stopDrag = () => {
    const active = activeDrag.current;
    if (!active) return null;
    map.off('mousemove', active.handleMove);
    map.off('touchmove', active.handleMove);
    map.off('mouseup', active.handleMapUp);
    map.off('touchend', active.handleMapUp);
    document.removeEventListener('mouseup', active.handleDocumentUp);
    document.removeEventListener('touchend', active.handleDocumentUp);
    if (active.restoreMapDragging) map.dragging.enable();
    activeDrag.current = null;
    return active.lastPoint;
  };

  useEffect(() => () => {
    stopDrag();
  }, [map]);

  const beginDrag = event => {
    if (disabled || activeDrag.current) return;
    suppressMapClickRef.current = true;
    if (event.originalEvent) {
      L.DomEvent.stopPropagation(event.originalEvent);
      L.DomEvent.preventDefault(event.originalEvent);
    }
    const startPoint = [event.latlng.lat, event.latlng.lng];
    const restoreMapDragging = map.dragging.enabled();
    if (restoreMapDragging) map.dragging.disable();

    const finish = () => {
      const point = stopDrag();
      onDraftPoint(null);
      if (point) onDropPoint(point);
      window.setTimeout(() => {
        suppressMapClickRef.current = false;
      }, 0);
    };
    const handleMove = moveEvent => {
      const point = [moveEvent.latlng.lat, moveEvent.latlng.lng];
      if (activeDrag.current) activeDrag.current.lastPoint = point;
      onDraftPoint(point);
    };
    const handleMapUp = () => finish();
    const handleDocumentUp = () => finish();

    activeDrag.current = {
      lastPoint: startPoint,
      restoreMapDragging,
      handleMove,
      handleMapUp,
      handleDocumentUp,
    };
    onDraftPoint(startPoint);
    map.on('mousemove', handleMove);
    map.on('touchmove', handleMove);
    map.on('mouseup', handleMapUp);
    map.on('touchend', handleMapUp);
    document.addEventListener('mouseup', handleDocumentUp);
    document.addEventListener('touchend', handleDocumentUp);
  };

  return (
    <Polyline
      positions={positions}
      pathOptions={{ color: '#000000', weight: 24, opacity: 0, interactive: !disabled }}
      eventHandlers={{ mousedown: beginDrag, touchstart: beginDrag }}
    />
  );
}

function MapInteraction({ mode, activeEndpoint, suppressMapClickRef, onPoint }) {
  useLanguage();
  useMapEvents({
    click(event) {
      if (suppressMapClickRef.current) {
        suppressMapClickRef.current = false;
        return;
      }
      onPoint([event.latlng.lat, event.latlng.lng], mode === 'custom' ? 'custom' : activeEndpoint);
    },
  });
  return null;
}

function FitRoute({ points, fitKey }) {
  useLanguage();
  const map = useMap();
  useEffect(() => {
    if (points.length >= 2) map.fitBounds(points, { padding: [34, 34], maxZoom: 14, animate: false });
    else if (points.length === 1) map.setView(points[0], 12, { animate: false });
  }, [fitKey, map]);
  return null;
}

function formatPoint(point) {
  return point ? `${point[0].toFixed(6)}, ${point[1].toFixed(6)}` : t("尚未設定");
}

function endpointFromValues(lat, lng) {
  return normalizeLatLng([lat, lng]);
}

export default function RouteBuilderModal({
  initialStart,
  initialEnd,
  initialStartName = '',
  initialEndName = '',
  onClose,
  onUseRoute,
}) {
  useLanguage();
  const [mode, setMode] = useState('road');
  const [startPoint, setStartPoint] = useState(() => normalizeLatLng(initialStart));
  const [endPoint, setEndPoint] = useState(() => normalizeLatLng(initialEnd));
  const [startCoordinateInputs, setStartCoordinateInputs] = useState(() => ({
    lat: normalizeLatLng(initialStart)?.[0] ?? '',
    lng: normalizeLatLng(initialStart)?.[1] ?? '',
  }));
  const [endCoordinateInputs, setEndCoordinateInputs] = useState(() => ({
    lat: normalizeLatLng(initialEnd)?.[0] ?? '',
    lng: normalizeLatLng(initialEnd)?.[1] ?? '',
  }));
  const [startQuery, setStartQuery] = useState(initialStartName);
  const [endQuery, setEndQuery] = useState(initialEndName);
  const [activeEndpoint, setActiveEndpoint] = useState('start');
  const [routeResult, setRouteResult] = useState(null);
  const [viaPoints, setViaPoints] = useState([]);
  const [draftViaPoint, setDraftViaPoint] = useState(null);
  const [customPoints, setCustomPoints] = useState([]);
  const [searchState, setSearchState] = useState({ endpoint: null, loading: false, results: [] });
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const suppressMapClickRef = useRef(false);
  const routeLine = useMemo(() => {
    if (mode === 'custom') return customPoints;
    return routeResult?.coordinates?.map(([lng, lat]) => [lat, lng]) || [];
  }, [customPoints, mode, routeResult]);

  const mapPoints = routeLine.length > 0
    ? routeLine
    : [startPoint, endPoint].filter(Boolean);
  const fitKey = mapPoints.length
    ? `${mode}-${mapPoints.length}-${formatPoint(mapPoints[0])}-${formatPoint(mapPoints[mapPoints.length - 1])}`
    : mode;

  const chooseMode = nextMode => {
    setMode(nextMode);
    setRouteResult(null);
    setViaPoints([]);
    setDraftViaPoint(null);
    setCustomPoints([]);
    setError('');
  };

  const handleMapPoint = (point, endpoint) => {
    setError('');
    if (endpoint === 'custom') {
      setCustomPoints(previous => [...previous, point]);
      return;
    }
    if (endpoint === 'start') {
      setStartPoint(point);
      setStartCoordinateInputs({ lat: point[0], lng: point[1] });
      setActiveEndpoint('end');
    } else {
      setEndPoint(point);
      setEndCoordinateInputs({ lat: point[0], lng: point[1] });
      setActiveEndpoint('start');
    }
    setRouteResult(null);
  };

  const updateCoordinate = (endpoint, coordinateIndex, value) => {
    const current = endpoint === 'start' ? startCoordinateInputs : endCoordinateInputs;
    const nextInputs = { ...current, [coordinateIndex === 0 ? 'lat' : 'lng']: value };
    const next = endpointFromValues(nextInputs.lat, nextInputs.lng);
    if (endpoint === 'start') {
      setStartCoordinateInputs(nextInputs);
      setStartPoint(next);
    } else {
      setEndCoordinateInputs(nextInputs);
      setEndPoint(next);
    }
    setRouteResult(null);
  };

  const handleSearch = async endpoint => {
    const query = endpoint === 'start' ? startQuery : endQuery;
    setSearchState({ endpoint, loading: true, results: [] });
    setError('');
    try {
      const results = await searchOsmPlaces(query);
      setSearchState({ endpoint, loading: false, results });
      if (results.length === 0) setError(t("找不到地點，請嘗試更完整的名稱或直接在地圖點選。"));
    } catch (searchError) {
      setSearchState({ endpoint: null, loading: false, results: [] });
      setError(searchError.message || t("地點搜尋失敗。"));
    }
  };

  const selectSearchResult = (endpoint, result) => {
    const point = [result.lat, result.lng];
    if (endpoint === 'start') {
      setStartPoint(point);
      setStartCoordinateInputs({ lat: point[0], lng: point[1] });
      setActiveEndpoint('end');
    } else {
      setEndPoint(point);
      setEndCoordinateInputs({ lat: point[0], lng: point[1] });
      setActiveEndpoint('start');
    }
    setRouteResult(null);
    setSearchState({ endpoint: null, loading: false, results: [] });
  };

  const generateRoute = async ({
    nextViaPoints = viaPoints,
    nextStartPoint = startPoint,
    nextEndPoint = endPoint,
  } = {}) => {
    if (!nextStartPoint || !nextEndPoint) {
      setError(t("請先搜尋地點、輸入座標，或在地圖點選起點和終點。"));
      return;
    }
    setWorking(true);
    setError('');
    try {
      const result = await fetchGeneratedRoute(mode, nextStartPoint, nextEndPoint, nextViaPoints);
      setRouteResult(result);
      setViaPoints(nextViaPoints);
    } catch (routeError) {
      setError(routeError.message || t("無法產生路線。"));
    } finally {
      setWorking(false);
    }
  };

  const updateViaPoints = nextViaPoints => {
    if (working) return;
    if (routeResult) generateRoute({ nextViaPoints });
    else setViaPoints(nextViaPoints);
  };

  const addViaPoint = point => {
    if (!routeResult || working) return;
    const insertAt = findViaInsertionIndex(routeResult.coordinates, viaPoints, point);
    const nextViaPoints = [...viaPoints];
    nextViaPoints.splice(insertAt, 0, point);
    generateRoute({ nextViaPoints });
  };

  const moveViaPoint = (index, point) => {
    const nextViaPoints = viaPoints.map((viaPoint, viaIndex) => viaIndex === index ? point : viaPoint);
    updateViaPoints(nextViaPoints);
  };

  const moveEndpoint = (endpoint, point) => {
    if (working) return;
    const shouldRegenerate = Boolean(routeResult);
    if (endpoint === 'start') {
      setStartPoint(point);
      setStartCoordinateInputs({ lat: point[0], lng: point[1] });
    } else {
      setEndPoint(point);
      setEndCoordinateInputs({ lat: point[0], lng: point[1] });
    }
    setError('');
    if (shouldRegenerate) {
      setRouteResult(null);
      generateRoute(endpoint === 'start'
        ? { nextStartPoint: point }
        : { nextEndPoint: point });
    }
  };

  const useRoute = async () => {
    const coordinates = mode === 'custom'
      ? customPoints.map(([lat, lng]) => [lng, lat])
      : routeResult?.coordinates;
    if (!coordinates || coordinates.length < 2) {
      setError(mode === 'custom' ? t("請在地圖繪製至少兩個點。") : t("請先產生路線。"));
      return;
    }

    const first = coordinates[0];
    const last = coordinates[coordinates.length - 1];
    const distanceKm = mode === 'custom'
      ? calculateRouteDistanceKm(coordinates)
      : routeResult.distanceKm;
    const geojson = createRouteGeoJSON({
      mode,
      coordinates,
      startName: initialStartName.trim(),
      endName: initialEndName.trim(),
      distanceKm,
      durationSeconds: routeResult?.durationSeconds,
    });

    setWorking(true);
    setError('');
    try {
      await onUseRoute({
        mode,
        geojson,
        distanceKm,
        startPoint: [first[1], first[0]],
        endPoint: [last[1], last[0]],
      });
    } catch (saveError) {
      setError(saveError.message || t("儲存路線檔案失敗。"));
      setWorking(false);
    }
  };

  const endpointEditor = (endpoint, label, coordinateInputs, query, setQuery) => {
    const isActive = activeEndpoint === endpoint;
    const searching = searchState.loading && searchState.endpoint === endpoint;
    return (
      <section className={`space-y-2 rounded-2xl border p-3 ${isActive ? 'border-app-accent/45 bg-app-accent/10' : 'border-app-separator/30 bg-app-fg/[0.035]'}`}>
        <button type="button" onClick={() => setActiveEndpoint(endpoint)} aria-pressed={isActive} className="flex min-h-10 w-full items-center justify-between gap-3 rounded-lg text-left">
          <span className="flex items-center gap-1.5 text-[13px] font-semibold text-app-fg">
            <MapPin className={`h-4 w-4 ${endpoint === 'start' ? 'text-app-success' : 'text-app-danger'}`} aria-hidden="true" />{t(label)}
          </span>
          <span className="text-[12px] text-app-secondary">{isActive ? t("地圖點選目標") : t("設為目標")}</span>
        </button>
        <div className="flex gap-2">
          <Input value={query} onChange={event => setQuery(event.target.value)} onKeyDown={event => {
            if (event.key === 'Enter') {
              event.preventDefault();
              handleSearch(endpoint);
            }
          }} placeholder={endpoint === 'start' ? t("搜尋出發地點或車站") : t("搜尋到達地點或車站")} aria-label={t("搜尋{0}", { 0: label })} />
          <Button type="button" size="icon" variant="outline" onClick={() => handleSearch(endpoint)} disabled={searchState.loading} aria-label={t("搜尋{0}", { 0: label })} title={t("搜尋{0}", { 0: label })}>
            {searching ? <LoaderCircle className="animate-spin" aria-hidden="true" /> : <Search aria-hidden="true" />}
          </Button>
        </div>
        {searchState.endpoint === endpoint && searchState.results.length > 0 && (
          <div className="app-scrollbar max-h-40 overflow-y-auto rounded-xl border border-app-separator/30 bg-app-surface" role="listbox" aria-label={t("{0}搜尋結果", { 0: label })}>
            {searchState.results.map(result => (
              <button key={result.id} type="button" role="option" aria-selected="false" onClick={() => selectSearchResult(endpoint, result)} className="block min-h-11 w-full border-b border-app-separator/25 px-3 py-2 text-left text-[12px] leading-relaxed text-app-secondary last:border-b-0 hover:bg-app-accent/10 hover:text-app-fg">
                {t(result.label)}
              </button>
            ))}
          </div>
        )}
        <div className="grid grid-cols-2 gap-2">
          <Input type="number" step="any" value={coordinateInputs.lat} onChange={event => updateCoordinate(endpoint, 0, event.target.value)} placeholder={t("緯度")} aria-label={t("{0}緯度", { 0: label })} className="text-[13px]" />
          <Input type="number" step="any" value={coordinateInputs.lng} onChange={event => updateCoordinate(endpoint, 1, event.target.value)} placeholder={t("經度")} aria-label={t("{0}經度", { 0: label })} className="text-[13px]" />
        </div>
      </section>
    );
  };

  const routeReady = mode === 'custom' ? customPoints.length >= 2 : Boolean(routeResult);
  const ModeIcon = MODE_ICONS[mode];
  const shownDistance = mode === 'custom'
    ? calculateRouteDistanceKm(customPoints.map(([lat, lng]) => [lng, lat]))
    : routeResult?.distanceKm;

  const serviceNote = mode === 'road'
    ? t("道路路線由 OSRM 使用 OpenStreetMap 道路資料計算；公用服務不保證可用性。")
    : mode === 'train'
      ? t("鐵路路線由 BRouter 的 rail 設定檔計算；結果可能受鐵路資料完整度影響。")
      : customPoints.length >= 2
        ? t("自訂路線約 {0} km。", { 0: shownDistance.toFixed(1) })
        : t("點選至少兩個位置即可建立自訂路線。");
  const footer = (
    <div className="flex flex-wrap items-center gap-2">
      <p className="min-w-[200px] flex-1 text-[12px] leading-relaxed text-app-secondary">
        {serviceNote}{mode !== 'custom' && routeResult ? t(" 路線距離約 {0} km。", { 0: routeResult.distanceKm.toFixed(1) }) : ''}
      </p>
      {mode !== 'custom' && (
        <Button type="button" variant="outline" onClick={() => generateRoute()} disabled={working}>
          {working && !routeReady ? <LoaderCircle className="animate-spin" aria-hidden="true" /> : <ModeIcon aria-hidden="true" />}{routeResult ? t("重新產生") : t("產生路線")}
        </Button>
      )}
      <Button type="button" onClick={useRoute} disabled={!routeReady || working}>
        {working && routeReady && <LoaderCircle className="animate-spin" aria-hidden="true" />}{t("使用並儲存路線")}
      </Button>
    </div>
  );

  return (
    <ResponsiveTaskSurface
      title={t("從地圖建立路線")}
      description={t("產生後會以 GeoJSON 儲存；搜尋位置不會更改站名。")}
      onClose={working ? () => {} : onClose}
      size="full"
      busy={working}
      footer={footer}
      bodyClassName="p-4 sm:p-5"
    >
      <div className="grid gap-4 lg:grid-cols-[360px_minmax(0,1fr)] lg:items-stretch">
        <div className="space-y-4">
          <div className="grid grid-cols-3 gap-1 rounded-2xl bg-app-fg/[0.07] p-1" role="tablist" aria-label={t("路線模式")}>
            {Object.entries(ROUTE_MODES).map(([key, config]) => {
              const Icon = MODE_ICONS[key];
              return (
                <button key={key} type="button" role="tab" aria-selected={mode === key} onClick={() => chooseMode(key)} className={`flex min-h-10 items-center justify-center gap-1.5 rounded-xl px-2 text-[12px] font-semibold transition-colors ${mode === key ? 'bg-app-surface text-app-fg shadow-sm' : 'text-app-secondary hover:text-app-fg'}`}>
                  <Icon className="h-4 w-4" aria-hidden="true" />{t(config.label)}
                </button>
              );
            })}
          </div>

          {mode === 'custom' ? (
            <div className="rounded-2xl bg-app-fg/[0.045] p-4">
              <p className="text-[13px] leading-relaxed text-app-secondary">{t("依次點擊地圖加入路線節點。目前有")} {customPoints.length} {t("個點。")}</p>
              <div className="mt-3 flex gap-2">
                <Button type="button" size="sm" variant="outline" onClick={() => setCustomPoints(points => points.slice(0, -1))} disabled={customPoints.length === 0}><Undo2 aria-hidden="true" />{t("復原")}</Button>
                <Button type="button" size="sm" variant="ghost" className="text-app-danger" onClick={() => setCustomPoints([])} disabled={customPoints.length === 0}><Trash2 aria-hidden="true" />{t("清除")}</Button>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              {endpointEditor('start', t("起點"), startCoordinateInputs, startQuery, setStartQuery)}
              {endpointEditor('end', t("終點"), endCoordinateInputs, endQuery, setEndQuery)}
              <div className="rounded-2xl bg-app-fg/[0.045] p-3">
                <p className="text-[12px] leading-relaxed text-app-secondary">
                  {routeResult
                    ? t("可拖曳綠色起點、紅色終點或橙色途經點；拖曳路線可加入途經點。目前有 {0} 個途經點。", { 0: viaPoints.length })
                    : t("搜尋只會定位座標，不會更改站名。可拖曳綠色起點及紅色終點；產生路線後也可拖曳路線加入途經點。")}
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button type="button" size="sm" variant="outline" onClick={() => updateViaPoints(viaPoints.slice(0, -1))} disabled={viaPoints.length === 0 || working}><Undo2 aria-hidden="true" />{t("移除上一個")}</Button>
                  <Button type="button" size="sm" variant="ghost" className="text-app-danger" onClick={() => updateViaPoints([])} disabled={viaPoints.length === 0 || working}><Trash2 aria-hidden="true" />{t("清除途經點")}</Button>
                </div>
              </div>
            </div>
          )}

          {error && <p role="alert" className="rounded-xl border border-app-danger/20 bg-app-danger/10 px-3 py-2.5 text-[12px] leading-relaxed text-app-danger">{t(error)}</p>}
        </div>

        <div className="relative z-0 h-[420px] overflow-hidden rounded-2xl border border-app-separator/30 lg:h-[min(650px,calc(88dvh-180px))] lg:min-h-[480px]">
            <MapContainer center={mapPoints[0] || [30, 120]} zoom={mapPoints.length ? 8 : 3} className="h-full w-full" preferCanvas zoomAnimation={false} fadeAnimation={false} markerZoomAnimation={false}>
              <TileLayer
                url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
                attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
              />
              <MapInteraction mode={mode} activeEndpoint={activeEndpoint} suppressMapClickRef={suppressMapClickRef} onPoint={handleMapPoint} />
              {mode !== 'custom' && <FitRoute points={mapPoints} fitKey={fitKey} />}
              {routeLine.length >= 2 && <Polyline positions={routeLine} pathOptions={{ color: mode === 'train' ? '#8b5cf6' : mode === 'road' ? '#2563eb' : '#f59e0b', weight: 5, opacity: 0.9 }} />}
              {mode !== 'custom' && routeLine.length >= 2 && (
                <DraggableRouteLine
                  positions={routeLine}
                  disabled={working}
                  suppressMapClickRef={suppressMapClickRef}
                  onDraftPoint={setDraftViaPoint}
                  onDropPoint={addViaPoint}
                />
              )}
              {mode !== 'custom' && startPoint && (
                <Marker
                  position={startPoint}
                  icon={START_ICON}
                  draggable={!working}
                  eventHandlers={{
                    dragstart: () => { suppressMapClickRef.current = true; },
                    dragend: event => {
                      const nextPoint = event.target.getLatLng();
                      moveEndpoint('start', [nextPoint.lat, nextPoint.lng]);
                      window.setTimeout(() => { suppressMapClickRef.current = false; }, 0);
                    },
                  }}
                />
              )}
              {mode !== 'custom' && endPoint && (
                <Marker
                  position={endPoint}
                  icon={END_ICON}
                  draggable={!working}
                  eventHandlers={{
                    dragstart: () => { suppressMapClickRef.current = true; },
                    dragend: event => {
                      const nextPoint = event.target.getLatLng();
                      moveEndpoint('end', [nextPoint.lat, nextPoint.lng]);
                      window.setTimeout(() => { suppressMapClickRef.current = false; }, 0);
                    },
                  }}
                />
              )}
              {mode !== 'custom' && viaPoints.map((point, index) => (
                <Marker
                  key={`via-${index}`}
                  position={point}
                  icon={VIA_ICON}
                  draggable={!working}
                  eventHandlers={{
                    dragend: event => {
                      const nextPoint = event.target.getLatLng();
                      moveViaPoint(index, [nextPoint.lat, nextPoint.lng]);
                    },
                  }}
                />
              ))}
              {mode !== 'custom' && draftViaPoint && <Marker position={draftViaPoint} icon={VIA_ICON} interactive={false} />}
              {mode === 'custom' && customPoints.map((point, index) => <CircleMarker key={`${point.join(',')}-${index}`} center={point} radius={index === 0 || index === customPoints.length - 1 ? 6 : 3} pathOptions={{ color: '#78350f', fillColor: '#f59e0b', fillOpacity: 1, weight: 1 }} />)}
            </MapContainer>
        </div>
      </div>
    </ResponsiveTaskSurface>
  );
}
