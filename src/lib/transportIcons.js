// Front-facing outline symbols for main trip types, shared by React and Leaflet.
export const TRANSPORT_ICON_GLYPHS = {
  aviation: {
    name: '航空', en: 'Air travel', key: 'plane',
    body: 'M9 12v-1a3 3 0 0 1 6 0v1l7 2v2l-7-1v.5a3 3 0 0 1-6 0V15l-7 1v-2Z',
    holes: 'M10.5 10.5h3v2h-3Z',
    lines: 'M12 8V3M6 16v2M18 16v2M10 21h4',
  },
  water: {
    name: '水上交通', en: 'Water transport', key: 'ferry',
    body: 'M4 11.5 12 9l8 2.5-2 6-6 2-6-2ZM6 10.8V5h12v5.8M10 5V2.5h4V5',
    holes: 'M8 7h3v2H8ZM13 7h3v2h-3Z',
    lines: 'M12 9v10.5M2 21q2.5-2 5 0 2.5 2 5 0 2.5-2 5 0 2.5 2 5 0',
  },
  'high-speed-rail': {
    name: '高速鐵路', en: 'High-speed rail', key: 'train-fast',
    body: 'M9 3h6c3 0 5 6 5 10 0 4-3.5 7-8 7s-8-3-8-7c0-4 2-10 5-10Z',
    holes: 'M9 6h6l1.5 4h-9ZM8 14h2v1.5H8ZM14 14h2v1.5h-2Z',
    lines: 'M9 20l-2 2M15 20l2 2',
  },
  railway: {
    name: '鐵路', en: 'Conventional rail', key: 'train',
    body: 'M8 3h8a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3Z',
    holes: 'M7.5 7h3.25v5H7.5ZM13.25 7h3.25v5h-3.25ZM7.5 15h2v1.5h-2ZM14.5 15h2v1.5h-2Z',
    lines: 'M9 19l-3 3M15 19l3 3M8.2 21h7.6',
  },
  metro: {
    name: '城市軌道', en: 'Metro / urban rail', key: 'metro',
    body: 'M9 8h6a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2Z',
    holes: 'M9.25 10.5h5.5V14h-5.5ZM9.25 16h1.5v1h-1.5ZM13.25 16h1.5v1h-1.5Z',
    lines: 'M2.5 17v-5a9.5 9.5 0 0 1 19 0v5M9 19l-1.5 2.5M15 19l1.5 2.5',
  },
  bus: {
    name: '巴士', en: 'Bus / coach', key: 'bus',
    body: 'M7 3.5h10a2.5 2.5 0 0 1 2.5 2.5v11a2 2 0 0 1-2 2h-11a2 2 0 0 1-2-2V6A2.5 2.5 0 0 1 7 3.5Z',
    holes: 'M7 7h10v5H7ZM7 15h2v1.5H7ZM15 15h2v1.5h-2Z',
    lines: 'M2 8v4M22 8v4M7 19v2M17 19v2',
  },
  hotel: {
    name: '住宿', en: 'Accommodation', key: 'hotel',
    body: 'M3 12h18v6H3ZM5 7h14a2 2 0 0 1 2 2v3H3V9a2 2 0 0 1 2-2Z',
    holes: 'M6 9h4v3H6ZM14 9h4v3h-4Z',
    lines: 'M3 18v3M21 18v3',
  },
  attraction: {
    name: '觀光', en: 'Sightseeing', key: 'attraction',
    body: 'M12 3 2.5 8v2h19V8ZM4 19h16v2H4Z',
    holes: '',
    lines: 'M6 10v9M12 10v9M18 10v9',
  },
  other: {
    name: '其他', en: 'Other', key: 'circle',
    body: 'M4 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5ZM12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5ZM20 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5Z',
    holes: '', lines: '',
  },
};

export const TRANSPORT_ICON_STROKE = 1.65;
export const TRANSPORT_ICON_WINDOW_STROKE = 1.3;

const iconByKey = new Map(Object.values(TRANSPORT_ICON_GLYPHS).map(glyph => [glyph.key, glyph]));

// Previously saved icon keys resolve to the matching main-type front view.
const LEGACY_ICON_KEYS = {
  'train-shinkansen': 'train-fast', 'train-ktx': 'train-fast',
  'train-intercity': 'train', 'train-limited-express': 'train',
  'train-express': 'train', 'train-special-rapid': 'train', 'train-rapid': 'train',
  'train-semi-express': 'train', 'train-commuter': 'train', 'train-sleeper': 'train',
  'tram': 'metro', 'light-rail': 'metro',
};

export const CATEGORY_ICON_OPTIONS = Object.values(TRANSPORT_ICON_GLYPHS).map(({ key, name }) => ({ key, label: name }));

export function normalizeTransportIcon(icon) {
  const key = LEGACY_ICON_KEYS[icon] || icon;
  return iconByKey.has(key) ? key : 'circle';
}

export function getTransportIcon(icon) {
  return iconByKey.get(normalizeTransportIcon(icon));
}

// Only trusted, bundled path data is interpolated; size is always numeric.
export function renderTransportIconSvg(icon, size = 24) {
  const glyph = getTransportIcon(icon);
  const iconSize = Number.isFinite(size) && size > 0 ? size : 24;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="${iconSize}" height="${iconSize}" fill="none" stroke="currentColor" stroke-width="${TRANSPORT_ICON_STROKE}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${glyph.body}"/>${glyph.holes ? `<path d="${glyph.holes}" stroke-width="${TRANSPORT_ICON_WINDOW_STROKE}"/>` : ''}${glyph.lines ? `<path d="${glyph.lines}"/>` : ''}</svg>`;
}
