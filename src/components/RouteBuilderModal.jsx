import { useMemo, useState, useEffect } from 'react';
import { MapContainer, TileLayer, CircleMarker, Polyline, useMap, useMapEvents } from 'react-leaflet';
import { Car, LoaderCircle, MapPin, PencilLine, Search, TrainFront, Trash2, Undo2, X } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  ROUTE_MODES,
  calculateRouteDistanceKm,
  createRouteGeoJSON,
  fetchGeneratedRoute,
  normalizeLatLng,
  searchOsmPlaces,
} from '../lib/routeBuilder';

const MODE_ICONS = {
  road: Car,
  train: TrainFront,
  custom: PencilLine,
};

function MapInteraction({ mode, activeEndpoint, onPoint }) {
  useMapEvents({
    click(event) {
      onPoint([event.latlng.lat, event.latlng.lng], mode === 'custom' ? 'custom' : activeEndpoint);
    },
  });
  return null;
}

function FitRoute({ points, fitKey }) {
  const map = useMap();
  useEffect(() => {
    if (points.length >= 2) map.fitBounds(points, { padding: [34, 34], maxZoom: 14 });
    else if (points.length === 1) map.setView(points[0], 12);
  }, [fitKey, map]);
  return null;
}

function formatPoint(point) {
  return point ? `${point[0].toFixed(6)}, ${point[1].toFixed(6)}` : '尚未設定';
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
  const [customPoints, setCustomPoints] = useState([]);
  const [searchState, setSearchState] = useState({ endpoint: null, loading: false, results: [] });
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const isDark = !document.documentElement.classList.contains('theme-light');
  const themedInputCls = isDark
    ? 'border-white/15 bg-white/5 text-white placeholder:text-white/30'
    : 'border-slate-300 bg-white text-slate-900 placeholder:text-slate-400';
  const themedOutlineButtonCls = isDark
    ? 'border-white/15 bg-white/5 text-white/80 hover:bg-white/10 hover:text-white'
    : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100 hover:text-slate-900';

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
      if (results.length === 0) setError('找不到地點，請嘗試更完整的名稱或直接在地圖點選。');
    } catch (searchError) {
      setSearchState({ endpoint: null, loading: false, results: [] });
      setError(searchError.message || '地點搜尋失敗。');
    }
  };

  const selectSearchResult = (endpoint, result) => {
    const point = [result.lat, result.lng];
    if (endpoint === 'start') {
      setStartPoint(point);
      setStartCoordinateInputs({ lat: point[0], lng: point[1] });
      setStartQuery(result.label);
      setActiveEndpoint('end');
    } else {
      setEndPoint(point);
      setEndCoordinateInputs({ lat: point[0], lng: point[1] });
      setEndQuery(result.label);
      setActiveEndpoint('start');
    }
    setRouteResult(null);
    setSearchState({ endpoint: null, loading: false, results: [] });
  };

  const generateRoute = async () => {
    if (!startPoint || !endPoint) {
      setError('請先搜尋地點、輸入座標，或在地圖點選起點和終點。');
      return;
    }
    setWorking(true);
    setError('');
    try {
      setRouteResult(await fetchGeneratedRoute(mode, startPoint, endPoint));
    } catch (routeError) {
      setError(routeError.message || '無法產生路線。');
    } finally {
      setWorking(false);
    }
  };

  const useRoute = async () => {
    const coordinates = mode === 'custom'
      ? customPoints.map(([lat, lng]) => [lng, lat])
      : routeResult?.coordinates;
    if (!coordinates || coordinates.length < 2) {
      setError(mode === 'custom' ? '請在地圖繪製至少兩個點。' : '請先產生路線。');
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
      startName: startQuery.trim(),
      endName: endQuery.trim(),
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
        startName: startQuery.trim(),
        endName: endQuery.trim(),
      });
    } catch (saveError) {
      setError(saveError.message || '儲存路線檔案失敗。');
      setWorking(false);
    }
  };

  const endpointEditor = (endpoint, label, coordinateInputs, query, setQuery) => {
    const isActive = activeEndpoint === endpoint;
    const searching = searchState.loading && searchState.endpoint === endpoint;
    return (
      <div className={`rounded-xl border p-3 space-y-2 ${isActive
        ? isDark ? 'border-blue-400/70 bg-blue-500/15' : 'border-blue-600/50 bg-blue-50'
        : isDark ? 'border-white/10 bg-white/5' : 'border-slate-200 bg-slate-50'}`}>
        <button type="button" onClick={() => setActiveEndpoint(endpoint)} className="w-full flex items-center justify-between text-left">
          <span className="text-xs font-medium text-app-fg flex items-center gap-1.5">
            <MapPin className={`w-3.5 h-3.5 ${endpoint === 'start'
              ? isDark ? 'text-emerald-400' : 'text-emerald-600'
              : isDark ? 'text-red-400' : 'text-red-600'}`} /> {label}
          </span>
          <span className="text-[10px] text-app-fg/60">{isActive ? '下一次地圖點選' : '設為點選目標'}</span>
        </button>
        <div className="flex gap-2">
          <Input value={query} onChange={event => setQuery(event.target.value)} onKeyDown={event => {
            if (event.key === 'Enter') {
              event.preventDefault();
              handleSearch(endpoint);
            }
          }} placeholder={endpoint === 'start' ? '搜尋出發地點或車站' : '搜尋到達地點或車站'} className={`h-8 text-xs ${themedInputCls}`} />
          <Button type="button" size="sm" variant="outline" onClick={() => handleSearch(endpoint)} disabled={searchState.loading} className={`h-8 px-2.5 ${themedOutlineButtonCls}`}>
            {searching ? <LoaderCircle className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
          </Button>
        </div>
        {searchState.endpoint === endpoint && searchState.results.length > 0 && (
          <div className={`rounded-lg border overflow-hidden ${isDark ? 'border-white/10 bg-slate-900' : 'border-slate-200 bg-white'}`}>
            {searchState.results.map(result => (
              <button key={result.id} type="button" onClick={() => selectSearchResult(endpoint, result)} className={`block w-full px-3 py-2 text-left text-[11px] text-app-fg/80 border-b last:border-b-0 ${isDark ? 'border-white/5 hover:bg-blue-500/15' : 'border-slate-100 hover:bg-blue-50'}`}>
                {result.label}
              </button>
            ))}
          </div>
        )}
        <div className="grid grid-cols-2 gap-2">
          <Input type="number" step="any" value={coordinateInputs.lat} onChange={event => updateCoordinate(endpoint, 0, event.target.value)} placeholder="緯度" className={`h-7 text-[11px] ${themedInputCls}`} />
          <Input type="number" step="any" value={coordinateInputs.lng} onChange={event => updateCoordinate(endpoint, 1, event.target.value)} placeholder="經度" className={`h-7 text-[11px] ${themedInputCls}`} />
        </div>
      </div>
    );
  };

  const routeReady = mode === 'custom' ? customPoints.length >= 2 : Boolean(routeResult);
  const ModeIcon = MODE_ICONS[mode];
  const shownDistance = mode === 'custom'
    ? calculateRouteDistanceKm(customPoints.map(([lat, lng]) => [lng, lat]))
    : routeResult?.distanceKm;

  return (
    <div className="fixed inset-0 z-[80] bg-black/75 flex items-center justify-center p-2 sm:p-4" onClick={event => event.target === event.currentTarget && onClose()}>
      <div className="w-full max-w-5xl max-h-[96vh] overflow-y-auto rounded-2xl border border-app-fg/10 bg-app-panel shadow-2xl">
        <div className="sticky top-0 z-[90] flex items-center justify-between px-4 py-3 border-b border-app-fg/10 bg-app-panel">
          <div>
            <h2 className="text-base font-bold text-app-fg">從地圖建立路線</h2>
            <p className="text-[11px] text-app-fg/60 mt-0.5">產生後會以 GeoJSON 儲存到目前的檔案儲存空間</p>
          </div>
          <button type="button" onClick={onClose} className="p-2 text-app-fg/40 hover:text-app-fg"><X className="w-5 h-5" /></button>
        </div>

        <div className="p-4 space-y-4">
          <div className="grid grid-cols-3 gap-2">
            {Object.entries(ROUTE_MODES).map(([key, config]) => {
              const Icon = MODE_ICONS[key];
              return (
                <button key={key} type="button" onClick={() => chooseMode(key)} className={`rounded-xl border px-3 py-2.5 text-xs font-medium flex items-center justify-center gap-2 transition-colors ${mode === key
                  ? isDark ? 'border-blue-400 bg-blue-500/20 text-blue-300' : 'border-blue-600 bg-blue-50 text-blue-700'
                  : isDark ? 'border-white/10 bg-white/5 text-white/70 hover:bg-white/10 hover:text-white' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100 hover:text-slate-900'}`}>
                  <Icon className="w-4 h-4" /> {config.label}
                </button>
              );
            })}
          </div>

          {mode === 'custom' ? (
            <div className="rounded-xl border border-app-fg/10 bg-app-fg/5 p-3 flex flex-wrap items-center gap-2">
              <p className="text-xs text-app-fg/60 flex-1 min-w-[220px]">依次點擊地圖加入路線節點。目前有 {customPoints.length} 個點。</p>
              <Button type="button" size="sm" variant="outline" onClick={() => setCustomPoints(points => points.slice(0, -1))} disabled={customPoints.length === 0} className={`h-8 text-xs ${themedOutlineButtonCls}`}><Undo2 className="w-3.5 h-3.5 mr-1" />復原</Button>
              <Button type="button" size="sm" variant="outline" onClick={() => setCustomPoints([])} disabled={customPoints.length === 0} className={`h-8 text-xs ${themedOutlineButtonCls} ${isDark ? 'text-red-300' : 'text-red-700'}`}><Trash2 className="w-3.5 h-3.5 mr-1" />清除</Button>
            </div>
          ) : (
            <div className="grid sm:grid-cols-2 gap-3">
              {endpointEditor('start', '起點', startCoordinateInputs, startQuery, setStartQuery)}
              {endpointEditor('end', '終點', endCoordinateInputs, endQuery, setEndQuery)}
            </div>
          )}

          <div className="h-[360px] sm:h-[440px] rounded-xl overflow-hidden border border-app-fg/10 relative z-0">
            <MapContainer center={mapPoints[0] || [30, 120]} zoom={mapPoints.length ? 8 : 3} className="w-full h-full">
              <TileLayer
                url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
                attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
              />
              <MapInteraction mode={mode} activeEndpoint={activeEndpoint} onPoint={handleMapPoint} />
              {mode !== 'custom' && <FitRoute points={mapPoints} fitKey={fitKey} />}
              {routeLine.length >= 2 && <Polyline positions={routeLine} pathOptions={{ color: mode === 'train' ? '#8b5cf6' : mode === 'road' ? '#2563eb' : '#f59e0b', weight: 5, opacity: 0.9 }} />}
              {mode !== 'custom' && startPoint && <CircleMarker center={startPoint} radius={7} pathOptions={{ color: '#052e16', fillColor: '#22c55e', fillOpacity: 1, weight: 2 }} />}
              {mode !== 'custom' && endPoint && <CircleMarker center={endPoint} radius={7} pathOptions={{ color: '#450a0a', fillColor: '#ef4444', fillOpacity: 1, weight: 2 }} />}
              {mode === 'custom' && customPoints.map((point, index) => <CircleMarker key={`${point.join(',')}-${index}`} center={point} radius={index === 0 || index === customPoints.length - 1 ? 6 : 3} pathOptions={{ color: '#78350f', fillColor: '#f59e0b', fillOpacity: 1, weight: 1 }} />)}
            </MapContainer>
          </div>

          {error && <p className={`text-xs border rounded-lg px-3 py-2 ${isDark ? 'text-red-300 bg-red-500/10 border-red-400/20' : 'text-red-700 bg-red-50 border-red-200'}`}>{error}</p>}

          <div className="flex flex-col sm:flex-row sm:items-center gap-3">
            <p className="text-[11px] text-app-fg/60 flex-1">
              {mode === 'road' && '道路路線由 OSRM 使用 OpenStreetMap 道路資料計算；公用服務不保證可用性。'}
              {mode === 'train' && '鐵路路線由 signal.eu.org 的 OSRM 鐵路服務計算；結果可能受鐵路資料完整度影響。'}
              {mode === 'custom' && (customPoints.length >= 2 ? `自訂路線約 ${shownDistance.toFixed(1)} km。` : '點選至少兩個位置即可建立自訂路線。')}
              {mode !== 'custom' && routeResult && ` 路線距離約 ${routeResult.distanceKm.toFixed(1)} km。`}
            </p>
            <div className="flex gap-2">
              {mode !== 'custom' && (
                <Button type="button" variant="outline" onClick={generateRoute} disabled={working} className={themedOutlineButtonCls}>
                  {working && !routeReady ? <LoaderCircle className="w-4 h-4 mr-1.5 animate-spin" /> : <ModeIcon className="w-4 h-4 mr-1.5" />}
                  {routeResult ? '重新產生' : '產生路線'}
                </Button>
              )}
              <Button type="button" onClick={useRoute} disabled={!routeReady || working} className={isDark ? 'bg-blue-600 hover:bg-blue-500 text-white' : 'bg-blue-700 hover:bg-blue-600 text-white'}>
                {working && routeReady && <LoaderCircle className="w-4 h-4 mr-1.5 animate-spin" />}使用並儲存路線
              </Button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
