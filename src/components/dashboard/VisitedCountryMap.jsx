// @ts-nocheck
import { useMemo } from 'react';
import { GeoJSON, MapContainer } from 'react-leaflet';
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

export default function VisitedCountryMap({ visitedCountries = new Set(), countryRankings = [], className = '' }) {
  const visitedSet = useMemo(() => new Set([...visitedCountries].map(code => String(code).toUpperCase())), [visitedCountries]);
  const rankingMap = useMemo(() => {
    const map = new Map();
    countryRankings.forEach(row => map.set(row.country, row));
    return map;
  }, [countryRankings]);

  const styleFeature = (feature) => {
    const code = getCountryCode(feature);
    return visitedSet.has(code) ? VISITED_STYLE : DEFAULT_STYLE;
  };

  const onEachFeature = (feature, layer) => {
    const code = getCountryCode(feature);
    const ranking = rankingMap.get(code);
    const label = formatCountryLabel(code, feature?.properties?.NAME_ZHT);
    const content = ranking
      ? `${label}<br/>${ranking.trips} 筆行程，${ranking.endpointCount} 次出發或到達`
      : label;
    layer.bindTooltip(content, { sticky: true });
  };

  return (
    <div className={`h-72 overflow-hidden rounded-2xl border border-app-separator/25 bg-app-fg/[0.035] md:h-80 ${className}`} role="region" aria-label={`到訪國家地圖，共 ${visitedSet.size} 個國家或地區`}>
      <MapContainer
        center={[22, 20]}
        zoom={1.45}
        minZoom={1}
        maxZoom={5}
        className="w-full h-full"
        zoomControl={false}
        scrollWheelZoom={false}
        attributionControl={false}
        worldCopyJump
        preferCanvas
        zoomAnimation={false}
        fadeAnimation={false}
      >
        <GeoJSON key={[...visitedSet].sort().join('-')} data={countries} style={styleFeature} onEachFeature={onEachFeature} />
      </MapContainer>
    </div>
  );
}
