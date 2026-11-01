// Outline symbols for main trip types on lucide's 24px grid, shared by React,
// Leaflet and the train-search results so a service looks the same everywhere.
export const TRANSPORT_ICON_GLYPHS = {
  aviation: {
    name: '航空', en: 'Air travel', key: 'plane',
    body: 'M17.8 19.2 16 11l3.5-3.5C21 6 21.5 4 21 3c-1-.5-3 0-4.5 1.5L13 8 4.8 6.2c-.5-.1-.9.1-1.1.5l-.3.5c-.2.5-.1 1 .3 1.3L9 12l-2 3H4l-1 1 3 2 2 3 1-1v-3l3-2 3.5 5.3c.3.4.8.5 1.3.3l.5-.2c.4-.3.6-.7.5-1.2Z',
    holes: '', lines: '',
  },
  water: {
    name: '水上交通', en: 'Water transport', key: 'ferry',
    body: 'M19.38 20A11.6 11.6 0 0 0 21 14l-8.188-3.639a2 2 0 0 0-1.624 0L3 14a11.6 11.6 0 0 0 2.81 7.76M19 13V7a2 2 0 0 0-2-2H7a2 2 0 0 0-2 2v6',
    holes: '',
    lines: 'M12 10.189V14M12 2v3M2 21c.6.5 1.2 1 2.5 1 2.5 0 2.5-2 5-2 1.3 0 1.9.5 2.5 1s1.2 1 2.5 1c2.5 0 2.5-2 5-2 1.3 0 1.9.5 2.5 1',
  },
  'high-speed-rail': {
    name: '高速鐵路', en: 'High-speed rail', key: 'train-fast',
    body: 'M2 17h14.5a5.5 5.5 0 0 0 5.2-3.7c.3-.9-.2-1.8-1.1-2.2L13 7H2',
    holes: 'M13 7l2.5 4H21M2 11h9',
    lines: 'M2 21h20',
  },
  railway: {
    name: '鐵路', en: 'Conventional rail', key: 'train',
    body: 'M9 19c-2.8 0-5-2.2-5-5v-4a8 8 0 0 1 16 0v4c0 2.8-2.2 5-5 5Z',
    holes: 'M8 3.1V7a4 4 0 0 0 8 0V3.1M9 15l-1-1M15 15l1-1',
    lines: 'M8 19l-2 3M16 19l2 3',
  },
  metro: {
    name: '城市軌道', en: 'Metro / urban rail', key: 'metro',
    body: 'M10 19a4 4 0 0 1-4-4v-3a6 6 0 1 1 12 0v3a4 4 0 0 1-4 4Z',
    holes: 'M15 6.8v1.4a3 2.8 0 1 1-6 0V6.8M10 15h.01M14 15h.01',
    lines: 'M2 22V12a10 10 0 1 1 20 0v10M9 19l-2 3M15 19l2 3',
  },
  bus: {
    name: '巴士', en: 'Bus / coach', key: 'bus',
    body: 'M18 18h3s.5-1.7.8-2.8c.1-.4.2-.8.2-1.2 0-.4-.1-.8-.2-1.2l-1.4-5C20.1 6.8 19.1 6 18 6H4a2 2 0 0 0-2 2v10h3',
    holes: 'M8 6v6M15 6v6M2 12h19.6',
    lines: 'M5 18a2 2 0 1 0 4 0 2 2 0 1 0-4 0M14 18a2 2 0 1 0 4 0 2 2 0 1 0-4 0M9 18h5',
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

export const TRANSPORT_ICON_STROKE = 2;

// Badge colours of the train-search modes (RailPlanner.css `--mode-*`), keyed by
// main-type icon. Accommodation and sightseeing have no search mode of their own.
const TRANSPORT_ICON_COLORS = {
  plane: '#9f1d2c', ferry: '#0ea5e9', 'train-fast': '#0f9f6e', train: '#3b82f6',
  metro: '#b07433', bus: '#ec4899', hotel: '#8b5cf6', attraction: '#65a30d', circle: '#8b95a5',
};

// Rail main types share one icon, so known names pick the matching search mode:
// 特快 = IC, 急行 = EXP, 普通 = regional; 快速 has no badge of its own.
const TRANSPORT_TYPE_COLORS = {
  鐵路: '#3b82f6', 普通鐵路: '#3b82f6', 高速鐵路: '#0f9f6e', 特快鐵路: '#e5484d',
  快速鐵路: '#eab308', 急行鐵路: '#f97316', 城市軌道: '#b07433',
};

// Train-search services without a trip type of their own. They stay out of
// the category picker, so saved icon keys such as 'tram' keep resolving to metro.
const ROUTE_MODE_GLYPHS = {
  tram: {
    body: 'M6 3h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z',
    holes: 'M4 11h16M12 3v8M8 15h.01M16 15h.01',
    lines: 'M8 19l-2 3M18 22l-2-3',
  },
  night: { body: 'M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9', holes: '', lines: 'M20 3v4M22 5h-4' },
  'cable-car': {
    body: 'M7 12h10a3 3 0 0 1 3 3v4a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3v-4a3 3 0 0 1 3-3Z',
    holes: 'M9 12v5M15 12v5M4 17h16',
    lines: 'M10 3h.01M14 2h.01M2 9l20-5M12 12V6.5',
  },
  'self-transfer': {
    body: 'M9 19h8.5a3.5 3.5 0 0 0 0-7h-11a3.5 3.5 0 0 1 0-7H15',
    holes: '',
    lines: 'M3 19a3 3 0 1 0 6 0 3 3 0 1 0-6 0M15 5a3 3 0 1 0 6 0 3 3 0 1 0-6 0',
  },
};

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

export function getTransportIconColor(icon) {
  return TRANSPORT_ICON_COLORS[normalizeTransportIcon(icon)];
}

/** @param {{ name?: string, icon?: string }} type */
export function getTransportTypeColor({ name, icon }) {
  return TRANSPORT_TYPE_COLORS[name] || getTransportIconColor(icon);
}

export function getRouteModeIcon(key) {
  return ROUTE_MODE_GLYPHS[key] || getTransportIcon(key);
}

// Only trusted, bundled path data is interpolated; size is always numeric.
export function renderTransportIconSvg(icon, size = 24) {
  const glyph = getTransportIcon(icon);
  const iconSize = Number.isFinite(size) && size > 0 ? size : 24;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="${iconSize}" height="${iconSize}" fill="none" stroke="currentColor" stroke-width="${TRANSPORT_ICON_STROKE}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${glyph.body}"/>${glyph.holes ? `<path d="${glyph.holes}"/>` : ''}${glyph.lines ? `<path d="${glyph.lines}"/>` : ''}</svg>`;
}
