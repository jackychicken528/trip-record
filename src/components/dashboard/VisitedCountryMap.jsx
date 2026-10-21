// @ts-nocheck
import { t } from '@/lib/i18n.js';
import { useLanguage } from '@/lib/LanguageContext';
import { useEffect, useMemo } from 'react';
import { GeoJSON, MapContainer, useMap } from 'react-leaflet';
import countries from '../../assets/ne_110m_admin_0_countries.json';
import { formatCountryLabel } from '../../lib/countryLabels';
import 'leaflet/dist/leaflet.css';

const VISITED_STYLE = {
  color: 'rgba(15,23,42,0.55)',
  weight: 0.6,
  fillColor: '#409cff',
  fillOpacity: 0.8,
};

const DEFAULT_STYLE = {
  color: 'rgba(148,163,184,0.35)',
  weight: 0.45,
  fillColor: '#94a3b8',
  fillOpacity: 0.16,
};

function getCountryCode(feature) {
  const props = feature?.properties || {};
  return props.ISO_A2_EH || props.ISO_A2 || props.WB_A2 || props.POSTAL || '';
}

function FitWorld() {
  useLanguage();
  const map = useMap();
  useEffect(() => {
    const fit = () => {
      map.invalidateSize();
      map.fitBounds([[-56, -175], [80, 180]], { padding: [5, 5], animate: false });
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(map.getContainer());
    return () => observer.disconnect();
  }, [map]);
  return null;
}

export default function VisitedCountryMap({ visitedCountries = new Set(), countryRankings = [], className = '', passport = false }) {
  const { language } = useLanguage();
  const visitedSet = useMemo(() => new Set([...visitedCountries].map(code => String(code).toUpperCase())), [visitedCountries]);
  const rankingMap = useMemo(() => {
    const map = new Map();
    countryRankings.forEach(row => map.set(row.country, row));
    return map;
  }, [countryRankings]);

  const styleFeature = (feature) => {
    const code = getCountryCode(feature);
    if (passport) return visitedSet.has(code)
      ? { color: '#a1e2e2', weight: 0.5, fillColor: '#62c6cc', fillOpacity: 1 }
      : { color: '#102e4b', weight: 0.5, fillColor: '#486b89', fillOpacity: 0.8 };
    return visitedSet.has(code) ? VISITED_STYLE : DEFAULT_STYLE;
  };

  const onEachFeature = (feature, layer) => {
    const code = getCountryCode(feature);
    const ranking = rankingMap.get(code);
    const label = formatCountryLabel(code, feature?.properties?.NAME_ZHT);
    const content = document.createElement('span');
    content.textContent = ranking ? t("{0} · {1} 筆行程，{2} 次出發或到達", { 0: label, 1: ranking.trips, 2: ranking.endpointCount }) : label;
    layer.bindTooltip(content, { sticky: true });
  };

  return (
    <div className={`h-72 overflow-hidden rounded-2xl border border-app-separator/25 bg-app-fg/[0.035] md:h-80 ${className}`} role="region" aria-label={t("到訪國家地圖，共 {0} 個國家或地區", { 0: visitedSet.size })}>
      <MapContainer
        center={[22, 20]}
        zoom={1.45}
        minZoom={0}
        maxZoom={5}
        className="w-full h-full"
        zoomControl={passport}
        zoomSnap={passport ? 0 : 1}
        scrollWheelZoom={false}
        attributionControl={false}
        worldCopyJump
        preferCanvas
        zoomAnimation={false}
        fadeAnimation={false}
      >
        {passport && <FitWorld />}
        <GeoJSON key={`${language}-${[...visitedSet].sort().join('-')}`} data={countries} style={styleFeature} onEachFeature={onEachFeature} />
      </MapContainer>
    </div>
  );
}
