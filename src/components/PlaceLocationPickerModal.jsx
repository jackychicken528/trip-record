// @ts-nocheck -- This project does not provide compatible JS declarations for react-leaflet/Leaflet.
import { useEffect, useState } from 'react';
import { MapContainer, Marker, TileLayer, useMap, useMapEvents } from 'react-leaflet';
import L from 'leaflet';
import { LoaderCircle, MapPin, Search, X } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { normalizeLatLng, searchOsmPlaces } from '../lib/routeBuilder';

const LOCATION_ICON = L.divIcon({
  className: '',
  html: '<div style="width:24px;height:24px;border-radius:50% 50% 50% 0;background:#2563eb;border:3px solid white;box-shadow:0 1px 7px rgba(0,0,0,.7);cursor:grab;transform:rotate(-45deg)"><div style="width:6px;height:6px;border-radius:50%;background:white;margin:6px"></div></div>',
  iconSize: [24, 24],
  iconAnchor: [12, 24],
});

function FocusLocation({ point, focusKey }) {
  const map = useMap();

  useEffect(() => {
    if (point) map.setView(point, Math.max(map.getZoom(), 16));
  }, [focusKey, map]);

  return null;
}

function MapLocationClick({ onChange }) {
  useMapEvents({
    click(event) {
      onChange([event.latlng.lat, event.latlng.lng]);
    },
  });
  return null;
}

export default function PlaceLocationPickerModal({
  placeName = '',
  category = '',
  initialPoint,
  onClose,
  onUseLocation,
}) {
  const [query, setQuery] = useState(placeName);
  const [point, setPoint] = useState(() => normalizeLatLng(initialPoint));
  const [focusKey, setFocusKey] = useState(0);
  const [results, setResults] = useState([]);
  const [selectedResultId, setSelectedResultId] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const isDark = !document.documentElement.classList.contains('theme-light');
  const placeType = category === '住宿' ? '住宿' : '景點';
  const inputCls = isDark
    ? 'border-white/15 bg-white/5 text-white placeholder:text-white/30'
    : 'border-slate-300 bg-white text-slate-900 placeholder:text-slate-400';
  const outlineButtonCls = isDark
    ? 'border-white/15 bg-white/5 text-white/80 hover:bg-white/10 hover:text-white'
    : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100 hover:text-slate-900';

  const updatePoint = nextPoint => {
    const normalized = normalizeLatLng(nextPoint);
    if (!normalized) return;
    setPoint(normalized);
    setError('');
  };

  const search = async () => {
    if (!query.trim()) {
      setError(`請先輸入${placeType}名稱或地址。`);
      return;
    }
    setLoading(true);
    setError('');
    setResults([]);
    setSelectedResultId(null);
    try {
      const nextResults = await searchOsmPlaces(query);
      setResults(nextResults);
      if (nextResults.length === 0) setError('找不到地點，請嘗試加入城市、地區或完整地址。');
    } catch (searchError) {
      setError(searchError.message || '地點搜尋失敗。');
    } finally {
      setLoading(false);
    }
  };

  const selectResult = result => {
    updatePoint([result.lat, result.lng]);
    setSelectedResultId(result.id);
    setFocusKey(key => key + 1);
  };

  const useLocation = () => {
    if (!point) {
      setError('請先選擇搜尋結果或在地圖點選位置。');
      return;
    }
    onUseLocation({ lat: point[0], lng: point[1] });
  };

  return (
    <div className="fixed inset-0 z-[80] bg-black/75 flex items-center justify-center p-2 sm:p-4" onClick={event => event.target === event.currentTarget && onClose()}>
      <div className="w-full max-w-3xl max-h-[96vh] overflow-y-auto rounded-2xl border border-app-fg/10 bg-app-panel shadow-2xl">
        <div className="sticky top-0 z-[90] flex items-center justify-between px-4 py-3 border-b border-app-fg/10 bg-app-panel">
          <div>
            <h2 className="text-base font-bold text-app-fg">搜尋{placeType}位置</h2>
            <p className="text-[11px] text-app-fg/60 mt-0.5">搜尋結果只會更新經緯度，不會更改「{placeName || `${placeType}名稱`}」</p>
          </div>
          <button type="button" onClick={onClose} className="p-2 text-app-fg/40 hover:text-app-fg"><X className="w-5 h-5" /></button>
        </div>

        <div className="p-4 space-y-3">
          <div className="flex gap-2">
            <Input
              value={query}
              onChange={event => setQuery(event.target.value)}
              onKeyDown={event => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  search();
                }
              }}
              placeholder={`搜尋${placeType}名稱或地址`}
              className={`h-9 text-sm ${inputCls}`}
              autoFocus
            />
            <Button type="button" variant="outline" onClick={search} disabled={loading} className={`h-9 px-3 ${outlineButtonCls}`}>
              {loading ? <LoaderCircle className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
              <span className="ml-1.5 hidden sm:inline">搜尋</span>
            </Button>
          </div>

          {results.length > 0 && (
            <div className={`max-h-48 overflow-y-auto rounded-xl border ${isDark ? 'border-white/10 bg-slate-900' : 'border-slate-200 bg-white'}`} role="menu" aria-label="OpenStreetMap 搜尋結果">
              {results.map(result => (
                <button
                  key={result.id}
                  type="button"
                  role="menuitem"
                  aria-current={selectedResultId === result.id ? 'true' : undefined}
                  onClick={() => selectResult(result)}
                  className={`flex w-full items-start gap-2 px-3 py-2.5 text-left text-xs border-b last:border-b-0 ${selectedResultId === result.id
                    ? isDark ? 'border-white/5 bg-blue-500/20 text-blue-200' : 'border-slate-100 bg-blue-50 text-blue-800'
                    : isDark ? 'border-white/5 text-app-fg/80 hover:bg-blue-500/15' : 'border-slate-100 text-app-fg/80 hover:bg-blue-50'}`}
                >
                  <MapPin className="w-3.5 h-3.5 mt-0.5 flex-shrink-0 text-blue-500" />
                  <span>{result.label}</span>
                </button>
              ))}
            </div>
          )}

          <p className="text-[11px] text-app-fg/60">選擇結果後可拖曳藍色標記微調位置，也可直接點擊地圖設定位置。</p>

          <div className="h-[330px] sm:h-[420px] rounded-xl overflow-hidden border border-app-fg/10 relative z-0">
            <MapContainer center={point || [30, 120]} zoom={point ? 16 : 3} className="w-full h-full">
              <TileLayer
                url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
                attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
              />
              <FocusLocation point={point} focusKey={focusKey} />
              <MapLocationClick onChange={updatePoint} />
              {point && (
                <Marker
                  position={point}
                  icon={LOCATION_ICON}
                  draggable
                  eventHandlers={{
                    dragend: event => {
                      const nextPoint = event.target.getLatLng();
                      updatePoint([nextPoint.lat, nextPoint.lng]);
                    },
                  }}
                />
              )}
            </MapContainer>
          </div>

          {point && (
            <div className="grid grid-cols-2 gap-3 rounded-xl border border-app-fg/10 bg-app-fg/5 px-3 py-2">
              <div>
                <span className="block text-[10px] text-app-fg/40">緯度</span>
                <span className="font-mono text-xs text-app-fg">{point[0].toFixed(6)}</span>
              </div>
              <div>
                <span className="block text-[10px] text-app-fg/40">經度</span>
                <span className="font-mono text-xs text-app-fg">{point[1].toFixed(6)}</span>
              </div>
            </div>
          )}

          {error && <p className={`text-xs border rounded-lg px-3 py-2 ${isDark ? 'text-red-300 bg-red-500/10 border-red-400/20' : 'text-red-700 bg-red-50 border-red-200'}`}>{error}</p>}

          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="outline" onClick={onClose} className={outlineButtonCls}>取消</Button>
            <Button type="button" onClick={useLocation} disabled={!point} className="bg-blue-600 hover:bg-blue-500 text-white">使用此位置</Button>
          </div>
        </div>
      </div>
    </div>
  );
}
