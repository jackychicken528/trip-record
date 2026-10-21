// @ts-nocheck -- This project does not provide compatible JS declarations for react-leaflet/Leaflet.
import { t } from '@/lib/i18n.js';
import { useLanguage } from '@/lib/LanguageContext';
import { useEffect, useState } from 'react';
import { MapContainer, Marker, TileLayer, useMap, useMapEvents } from 'react-leaflet';
import L from 'leaflet';
import { LoaderCircle, MapPin, Search } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { normalizeLatLng, searchOsmPlaces } from '../lib/routeBuilder';
import ResponsiveTaskSurface from './design/ResponsiveTaskSurface';

const LOCATION_ICON = L.divIcon({
  className: '',
  html: '<div style="width:24px;height:24px;border-radius:50% 50% 50% 0;background:#2563eb;border:3px solid white;box-shadow:0 1px 7px rgba(0,0,0,.7);cursor:grab;transform:rotate(-45deg)"><div style="width:6px;height:6px;border-radius:50%;background:white;margin:6px"></div></div>',
  iconSize: [24, 24],
  iconAnchor: [12, 24],
});

function FocusLocation({ point, focusKey }) {
  useLanguage();
  const map = useMap();

  useEffect(() => {
    if (point) map.setView(point, Math.max(map.getZoom(), 16), { animate: false });
  }, [focusKey, map]);

  return null;
}

function MapLocationClick({ onChange }) {
  useLanguage();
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
  isAccommodation = category === '住宿',
  initialPoint,
  onClose,
  onUseLocation,
}) {
  useLanguage();
  const [query, setQuery] = useState(placeName);
  const [point, setPoint] = useState(() => normalizeLatLng(initialPoint));
  const [focusKey, setFocusKey] = useState(0);
  const [results, setResults] = useState([]);
  const [selectedResultId, setSelectedResultId] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const placeType = isAccommodation ? t('住宿') : t("景點");

  const updatePoint = nextPoint => {
    const normalized = normalizeLatLng(nextPoint);
    if (!normalized) return;
    setPoint(normalized);
    setError('');
  };

  const search = async () => {
    if (!query.trim()) {
      setError(t("請先輸入{0}名稱或地址。", { 0: placeType }));
      return;
    }
    setLoading(true);
    setError('');
    setResults([]);
    setSelectedResultId(null);
    try {
      const nextResults = await searchOsmPlaces(query);
      setResults(nextResults);
      if (nextResults.length === 0) setError(t("找不到地點，請嘗試加入城市、地區或完整地址。"));
    } catch (searchError) {
      setError(searchError.message || t("地點搜尋失敗。"));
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
      setError(t("請先選擇搜尋結果或在地圖點選位置。"));
      return;
    }
    onUseLocation({ lat: point[0], lng: point[1] });
  };

  const footer = (
    <div className="grid grid-cols-2 gap-3">
      <Button type="button" variant="outline" onClick={onClose}>{t("取消")}</Button>
      <Button type="button" onClick={useLocation} disabled={!point}>{t("使用此位置")}</Button>
    </div>
  );

  return (
    <ResponsiveTaskSurface
      title={t("搜尋{0}位置", { 0: placeType })}
      description={`只更新經緯度，不會更改「${placeName || t("{0}名稱", { 0: placeType })}」`}
      onClose={onClose}
      size="lg"
      busy={loading}
      footer={footer}
      bodyClassName="p-4 sm:p-5"
    >
      <div className="grid gap-4 md:grid-cols-[300px_minmax(0,1fr)] md:items-stretch">
        <div className="space-y-3">
          <div className="flex gap-2">
            <Input value={query} onChange={event => setQuery(event.target.value)} onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); search(); } }} placeholder={t("搜尋{0}名稱或地址", { 0: placeType })} autoFocus aria-label={t("搜尋{0}名稱或地址", { 0: placeType })} />
            <Button type="button" variant="outline" size="icon" onClick={search} disabled={loading} aria-label={t("搜尋位置")} title={t("搜尋位置")}>
              {loading ? <LoaderCircle className="animate-spin" aria-hidden="true" /> : <Search aria-hidden="true" />}
            </Button>
          </div>

          {results.length > 0 ? (
            <div className="app-scrollbar max-h-56 overflow-y-auto rounded-2xl border border-app-separator/30 bg-app-surface md:max-h-[430px]" role="listbox" aria-label={t("OpenStreetMap 搜尋結果")}>
              {results.map(result => (
                <button
                  key={result.id}
                  type="button"
                  role="option"
                  aria-selected={selectedResultId === result.id}
                  onClick={() => selectResult(result)}
                  className={`flex min-h-12 w-full items-start gap-2 border-b border-app-separator/25 px-3 py-2.5 text-left text-[13px] leading-relaxed last:border-b-0 ${selectedResultId === result.id ? 'bg-app-accent/12 text-app-fg' : 'text-app-secondary hover:bg-app-fg/[0.05] hover:text-app-fg'}`}
                >
                  <MapPin className="mt-0.5 h-4 w-4 flex-none text-app-accent" aria-hidden="true" />
                  <span>{t(result.label)}</span>
                </button>
              ))}
            </div>
          ) : (
            <div className="rounded-2xl bg-app-fg/[0.045] p-4 text-[12px] leading-relaxed text-app-secondary">{t("搜尋後選取結果，或直接在地圖點選。標記可以拖曳微調。")}</div>
          )}

          {point && (
            <dl className="grid grid-cols-2 gap-3 rounded-2xl bg-app-fg/[0.045] p-3">
              <div><dt className="text-[12px] text-app-secondary">{t("緯度")}</dt><dd className="mt-0.5 font-mono text-[13px] tabular-nums text-app-fg">{point[0].toFixed(6)}</dd></div>
              <div><dt className="text-[12px] text-app-secondary">{t("經度")}</dt><dd className="mt-0.5 font-mono text-[13px] tabular-nums text-app-fg">{point[1].toFixed(6)}</dd></div>
            </dl>
          )}
          {error && <p role="alert" className="rounded-xl border border-app-danger/20 bg-app-danger/10 px-3 py-2.5 text-[12px] leading-relaxed text-app-danger">{t(error)}</p>}
        </div>

        <div className="relative z-0 h-[360px] overflow-hidden rounded-2xl border border-app-separator/30 md:h-[520px]">
          <MapContainer center={point || [30, 120]} zoom={point ? 16 : 3} className="h-full w-full" preferCanvas zoomAnimation={false} fadeAnimation={false} markerZoomAnimation={false}>
            <TileLayer url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' />
            <FocusLocation point={point} focusKey={focusKey} />
            <MapLocationClick onChange={updatePoint} />
            {point && <Marker position={point} icon={LOCATION_ICON} draggable eventHandlers={{ dragend: event => { const nextPoint = event.target.getLatLng(); updatePoint([nextPoint.lat, nextPoint.lng]); } }} />}
          </MapContainer>
        </div>
      </div>
    </ResponsiveTaskSurface>
  );
}
