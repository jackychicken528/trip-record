/// <reference types="vite/client" />

import { normalizeTransportIcon } from './transportIcons.js';
import { getMapStyleForTheme } from './theme.js';

export const DEFAULT_CATEGORIES = [
  { name: '航空', color: '#60a5fa', icon: 'plane', is_default: true },
  { name: '新幹線', color: '#f472b6', icon: 'train-fast', is_default: true },
  { name: '特急', color: '#fb923c', icon: 'train', is_default: true },
  { name: '急行', color: '#a78bfa', icon: 'train', is_default: true },
  { name: '快速', color: '#34d399', icon: 'train', is_default: true },
  { name: '普通', color: '#94a3b8', icon: 'train', is_default: true },
  { name: '地鐵', color: '#22d3ee', icon: 'metro', is_default: true },
  { name: '輕軌', color: '#a3e635', icon: 'metro', is_default: true },
  { name: '巴士', color: '#fbbf24', icon: 'bus', is_default: true },
  { name: '渡輪', color: '#38bdf8', icon: 'ferry', is_default: true },
  { name: '其他', color: '#e2e8f0', icon: 'circle', is_default: true },
  { name: '住宿', color: '#f59e0b', icon: 'hotel', is_default: true },
  { name: '觀光', color: '#10b981', icon: 'attraction', is_default: true },
];

const DEFAULT_CATEGORY_BY_NAME = new Map(DEFAULT_CATEGORIES.map(category => [category.name, category]));

// Categories used before hierarchical types were introduced are intentionally
// kept as subtypes. This makes old trips readable while giving users a useful
// starting hierarchy for new accounts and for legacy settings migration.
export const DEFAULT_TRANSPORT_TYPES = [
  {
    id: 'main-air', name: '航空', icon: 'plane', is_default: true,
    subtypes: ['航空'],
  },
  {
    id: 'main-water', name: '水上交通', icon: 'ferry', is_default: true,
    subtypes: ['郵輪', '渡輪'],
  },
  {
    id: 'main-high-speed-rail', name: '高速鐵路', icon: 'train-fast', is_default: true,
    subtypes: ['高速鐵路', '新幹線', 'KTX', '臥鋪高鐵'],
  },
  {
    id: 'main-rail', name: '鐵路', icon: 'train', is_default: true,
    subtypes: ['特急', '新快速', '急行', '普通', '準急', '特快', '快速', '市域鐵路'],
  },
  {
    id: 'main-city-rail', name: '城市軌道', icon: 'metro', is_default: true,
    subtypes: ['地鐵', '路面電車', '輕軌'],
  },
  {
    id: 'main-bus', name: '巴士', icon: 'bus', is_default: true,
    subtypes: ['巴士'],
  },
  {
    id: 'main-hotel', name: '住宿', icon: 'hotel', is_default: true,
    subtypes: ['住宿'],
  },
  {
    id: 'main-attraction', name: '觀光', icon: 'attraction', is_default: true,
    subtypes: ['觀光'],
  },
  {
    id: 'main-other', name: '其他', icon: 'circle', is_default: true,
    subtypes: ['其他'],
  },
].map(main => ({
  ...main,
  subtypes: main.subtypes.map(name => ({
    ...(DEFAULT_CATEGORY_BY_NAME.get(name) || { color: '#94a3b8', icon: main.icon, is_default: true }),
    name,
    icon: main.icon,
  })),
}));

const CARTO_BASEMAP_KEY = import.meta.env?.VITE_CARTO_BASEMAP_KEY?.trim();

function cartoRasterTiles(style) {
  const tileUrl = `https://{s}.basemaps.cartocdn.com/${style}/{z}/{x}/{y}{r}.png`;
  return CARTO_BASEMAP_KEY
    ? `${tileUrl}?key=${encodeURIComponent(CARTO_BASEMAP_KEY)}`
    : tileUrl;
}

export const MAP_STYLES = {
  default: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
  dark: cartoRasterTiles('dark_all'),
  plain: cartoRasterTiles('light_all'),
  satellite: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
};

export const MAP_STYLE_LABELS = {
  default: '預設',
  dark: '深色',
  plain: '簡約',
  satellite: '衛星',
};

// 'auto' (or a missing/unknown value) keeps the map matched to the theme.
export const DEFAULT_MAP_STYLE_AUTO = 'auto';
export function resolveDefaultMapStyle(defaultStyle, resolvedTheme) {
  return Object.hasOwn(MAP_STYLES, defaultStyle || '') ? defaultStyle : getMapStyleForTheme(resolvedTheme);
}

const FALLBACK_CATEGORY_COLOR = '#94a3b8';

function slugPart(value) {
  return encodeURIComponent(String(value || '').trim().normalize('NFKC'))
    .replace(/%/g, '_')
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 80) || 'unnamed';
}

function cloneDefaultTransportTypes() {
  return DEFAULT_TRANSPORT_TYPES.map((main, mainIndex) => ({
    ...main,
    id: main.id || `main-${slugPart(main.name)}-${mainIndex}`,
    subtypes: main.subtypes.map((subtype, subtypeIndex) => ({
      ...subtype,
      id: /** @type {any} */ (subtype).id || `sub-${slugPart(main.name)}-${slugPart(subtype.name)}-${subtypeIndex}`,
      main_id: main.id || `main-${slugPart(main.name)}-${mainIndex}`,
      is_default: subtype.is_default !== false,
    })),
  }));
}

function legacyCategoryEntry(category) {
  const name = String(category?.name || '').trim();
  const fallback = /** @type {any} */ (DEFAULT_CATEGORY_BY_NAME.get(name) || {});
  return {
    ...fallback,
    ...category,
    name,
    color: category?.color || fallback.color || FALLBACK_CATEGORY_COLOR,
    icon: category?.icon || fallback.icon || 'circle',
    is_default: category?.is_default ?? fallback.is_default ?? false,
  };
}

function migrateLegacyCategories(categories) {
  const hasLegacyOrder = Array.isArray(categories) && categories.length > 0;
  const source = hasLegacyOrder
    ? categories.map(legacyCategoryEntry).filter(category => category.name)
    : DEFAULT_CATEGORIES.map(legacyCategoryEntry);
  const byName = new Map(source.map(category => [category.name, category]));
  const usedNames = new Set();
  const migrated = cloneDefaultTransportTypes().map(main => ({
    ...main,
    subtypes: main.subtypes.map(subtype => {
      const legacy = byName.get(subtype.name);
      usedNames.add(subtype.name);
      return legacy
        ? { ...subtype, ...legacy, id: subtype.id, main_id: main.id, legacy_names: legacy.legacy_names || [] }
        : subtype;
    }),
  }));

  const custom = source.filter(category => !usedNames.has(category.name));
  if (custom.length > 0) {
    const other = migrated.find(main => main.id === 'main-other') || {
      id: 'main-other', name: '其他', icon: 'circle', is_default: false, subtypes: [],
    };
    if (!migrated.includes(other)) migrated.push(other);
    other.subtypes.push(...custom.map((category, index) => ({
      ...category,
      id: category.id || `sub-main-other-${slugPart(category.name)}-${index}`,
      main_id: other.id,
    })));
  }
  if (hasLegacyOrder) {
    const sourceOrder = new Map(source.map((category, index) => [category.name, index]));
    const firstSubtypeIndex = main => Math.min(
      ...main.subtypes.map(subtype => sourceOrder.has(subtype.name) ? sourceOrder.get(subtype.name) : Infinity),
    );
    migrated.forEach(main => {
      main.subtypes.sort((left, right) => (
        (sourceOrder.get(left.name) ?? Infinity) - (sourceOrder.get(right.name) ?? Infinity)
      ));
    });
    migrated.sort((left, right) => firstSubtypeIndex(left) - firstSubtypeIndex(right));
  }
  return migrated;
}

function normalizeTransportTypes(rawTypes) {
  if (!Array.isArray(rawTypes) || rawTypes.length === 0) return cloneDefaultTransportTypes();
  const usedMainIds = new Set();
  const usedSubtypeIds = new Set();
  return rawTypes.map((rawMain, mainIndex) => {
    const mainName = String(rawMain?.name || '').trim() || `主類別 ${mainIndex + 1}`;
    let mainId = String(rawMain?.id || rawMain?.main_id || `main-${slugPart(mainName)}-${mainIndex}`);
    while (usedMainIds.has(mainId)) mainId = `${mainId}-${mainIndex}`;
    usedMainIds.add(mainId);
    const rawSubtypes = rawMain?.subtypes || rawMain?.sub_categories || rawMain?.children || [];
    const subtypes = Array.isArray(rawSubtypes) ? rawSubtypes : [];
    const mainIcon = normalizeTransportIcon(rawMain?.icon);
    return {
      ...rawMain,
      id: mainId,
      name: mainName,
      icon: mainIcon,
      is_default: rawMain?.is_default ?? false,
      subtypes: subtypes.map((rawSubtype, subtypeIndex) => {
        const subtypeName = String(rawSubtype?.name || '').trim() || `子類別 ${subtypeIndex + 1}`;
        let subtypeId = String(rawSubtype?.id || rawSubtype?.subtype_id || `sub-${slugPart(mainName)}-${slugPart(subtypeName)}-${subtypeIndex}`);
        while (usedSubtypeIds.has(subtypeId)) subtypeId = `${subtypeId}-${subtypeIndex}`;
        usedSubtypeIds.add(subtypeId);
        return {
          ...rawSubtype,
          id: subtypeId,
          main_id: mainId,
          name: subtypeName,
          color: rawSubtype?.color || FALLBACK_CATEGORY_COLOR,
          icon: mainIcon,
          is_default: rawSubtype?.is_default ?? false,
          legacy_names: Array.isArray(rawSubtype?.legacy_names) ? rawSubtype.legacy_names : [],
        };
      }),
    };
  });
}

export function getTransportTypes(settings) {
  return normalizeTransportTypes(
    Array.isArray(settings?.transport_types) && settings.transport_types.length > 0
      ? settings.transport_types
      : migrateLegacyCategories(settings?.categories),
  );
}

export function flattenTransportTypes(transportTypes) {
  return normalizeTransportTypes(transportTypes).flatMap(main => main.subtypes.map(subtype => ({
    ...subtype,
    main_id: main.id,
    main_name: main.name,
    main_icon: main.icon,
  })));
}

function rawTripCategory(tripOrCategory) {
  return typeof tripOrCategory === 'object'
    ? String(tripOrCategory?.category || '').trim()
    : String(tripOrCategory || '').trim();
}

function findSubtype(tripOrCategory, settings) {
  const raw = rawTripCategory(tripOrCategory);
  const subtypeId = typeof tripOrCategory === 'object'
    ? String(tripOrCategory?.category_id || tripOrCategory?.subtype_id || '').trim()
    : '';
  const types = getTransportTypes(settings);
  for (const main of types) {
    const match = main.subtypes.find(subtype => (
      (subtypeId && subtype.id === subtypeId)
      || subtype.name === raw
      || subtype.legacy_names?.includes(raw)
    ));
    if (match) return { main, subtype: match };
  }
  return null;
}

export function getTripTransportType(tripOrCategory, settings) {
  const found = findSubtype(tripOrCategory, settings);
  if (found) return found;
  const raw = rawTripCategory(tripOrCategory);
  const orphanId = `orphan-${slugPart(raw)}`;
  const savedMain = typeof tripOrCategory === 'object'
    ? getTransportTypes(settings).find(main => main.id === tripOrCategory?.main_category_id)
    : null;
  return {
    main: savedMain || {
      id: 'main-unclassified',
      name: '未分類',
      icon: 'circle',
      is_default: false,
      subtypes: [],
    },
    subtype: {
      id: orphanId,
      main_id: savedMain?.id || 'main-unclassified',
      name: raw || '未分類',
      color: FALLBACK_CATEGORY_COLOR,
      icon: savedMain?.icon || 'circle',
      is_default: false,
    },
  };
}

export function getTransportFilterKey(kind, id) {
  return `${kind}:${id}`;
}

export function getTransportFilterGroups(settings, trips = []) {
  const groups = getTransportTypes(settings).map(main => ({
    ...main,
    kind: 'main',
    key: getTransportFilterKey('main', main.id),
    subtypes: main.subtypes.map(subtype => ({
      ...subtype,
      kind: 'sub',
      key: getTransportFilterKey('sub', subtype.id),
      main_id: main.id,
      main_name: main.name,
    })),
  }));
  const byMainId = new Map(groups.map(main => [main.id, main]));
  const knownSubtypeIds = new Set(groups.flatMap(main => main.subtypes.map(subtype => subtype.id)));
  const orphanSubtypes = new Map();
  trips.forEach(trip => {
    const { main, subtype } = getTripTransportType(trip, settings);
    if (knownSubtypeIds.has(subtype.id)) return;
    if (!orphanSubtypes.has(subtype.id)) orphanSubtypes.set(subtype.id, { ...subtype, kind: 'sub', key: getTransportFilterKey('sub', subtype.id), main_id: main.id, main_name: main.name });
  });
  if (orphanSubtypes.size > 0) {
    orphanSubtypes.forEach(subtype => {
      let main = byMainId.get(subtype.main_id);
      if (!main) {
        main = { id: 'main-unclassified', name: '未分類', icon: 'circle', is_default: false,
          kind: 'main', key: getTransportFilterKey('main', 'main-unclassified'), subtypes: [] };
        byMainId.set(main.id, main);
        groups.push(main);
      }
      main.subtypes.push(subtype);
    });
  }
  return groups;
}

export function getTripTransportFilterKeys(trip, settings) {
  const { main, subtype } = getTripTransportType(trip, settings);
  return [
    getTransportFilterKey('main', main.id),
    getTransportFilterKey('sub', subtype.id),
    rawTripCategory(trip),
    ...(subtype.legacy_names || []),
  ].filter(Boolean);
}

export function isTripVisibleByTransportFilters(trip, hiddenKeys, settings) {
  const hidden = hiddenKeys instanceof Set ? hiddenKeys : new Set(hiddenKeys || []);
  return getTripTransportFilterKeys(trip, settings).every(key => !hidden.has(key));
}

export function isTripVisibleByListFilters(trip, filters = {}, settings) {
  if (!isTripVisibleByTransportFilters(trip, filters.hiddenCategories, settings)) return false;
  if (filters.dateFrom && trip.date < filters.dateFrom) return false;
  if (filters.dateTo && trip.date > filters.dateTo) return false;
  return true;
}

export function getCategories(settings) {
  return flattenTransportTypes(getTransportTypes(settings));
}

export function getCategoryColor(category, settings) {
  return findSubtype(category, settings)?.subtype?.color || FALLBACK_CATEGORY_COLOR;
}

export function getCategoryIcon(category, settings) {
  return getTripTransportType(category, settings).main.icon;
}

export function isAccommodationCategory(tripOrCategory, settings) {
  return rawTripCategory(tripOrCategory) === '住宿'
    || getTripTransportType(tripOrCategory, settings).main.id === 'main-hotel';
}

export function isAttractionCategory(tripOrCategory, settings) {
  return rawTripCategory(tripOrCategory) === '觀光'
    || getTripTransportType(tripOrCategory, settings).main.id === 'main-attraction';
}

export function isSpecialCategory(tripOrCategory, settings) {
  return isAccommodationCategory(tripOrCategory, settings) || isAttractionCategory(tripOrCategory, settings);
}

// Absolute time of a trip's departure or arrival. Explicit offsets describe
// that station's clock; without one, the stored wall-clock time is read in
// the browser's local timezone. Returns null without a valid date and time.
export function tripTimeInstant(trip, side, { endOfDayFallback = false } = {}) {
  const date = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(trip?.date || ''));
  if (!date) return null;
  const [, year, month, day] = date.map(Number);
  const dayOffset = side === 'arrival' ? Number(trip.arrival_day_offset) || 0 : 0;
  const time = /^(\d{2}):(\d{2})$/.exec(String(trip[`${side}_time`] || ''));
  const hasTime = time && Number(time[1]) < 24 && Number(time[2]) < 60;
  if (!hasTime && !endOfDayFallback) return null;
  const offset = trip[`${side}_tz_offset`];
  const hasOffset = offset !== undefined && offset !== null
    && String(offset).trim() !== '' && Number.isFinite(Number(offset));
  return hasOffset
    ? (hasTime
      ? Date.UTC(year, month - 1, day + dayOffset, Number(time[1]), Number(time[2]))
      : Date.UTC(year, month - 1, day + dayOffset + 1)) - Number(offset) * 60 * 60 * 1000
    : (hasTime
      ? new Date(year, month - 1, day + dayOffset, Number(time[1]), Number(time[2])).getTime()
      : new Date(year, month - 1, day + dayOffset + 1).getTime());
}

export function isFutureTrip(trip, now = Date.now()) {
  const date = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(trip.date || ''));
  if (!date) return false;
  const [, year, month, day] = date.map(Number);

  if (isSpecialCategory(trip) || ['main-hotel', 'main-attraction'].includes(trip.main_category_id)) {
    const endOfDay = new Date(year, month - 1, day, 23, 59, 59, 999).getTime();
    return endOfDay >= now;
  }

  const end = tripTimeInstant(trip, 'arrival', { endOfDayFallback: true });
  const actualArrival = trip._railRealtime?.arrival;
  const actualArrivalTime = actualArrival?.actual && Number.isFinite(Date.parse(actualArrival.time))
    ? Date.parse(actualArrival.time)
    : null;
  const tripEnd = actualArrivalTime ?? end;
  return tripEnd + 60 * 60 * 1000 > now;
}

export function daysFromNow(dateStr) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const d = new Date(dateStr);
  d.setHours(0, 0, 0, 0);
  return Math.round((Number(d) - Number(today)) / (1000 * 60 * 60 * 24));
}

export function calcDurationMinutes(depTime, depTzOffset, arrTime, arrDayOffset, arrTzOffset) {
  if (!depTime || !arrTime) return null;
  const [dh, dm] = depTime.split(':').map(Number);
  const [ah, am] = arrTime.split(':').map(Number);
  if (isNaN(dh) || isNaN(dm) || isNaN(ah) || isNaN(am)) return null;

  const depTz = Number(depTzOffset) || 0;
  const arrTz = Number(arrTzOffset) || 0;
  const dayOff = Number(arrDayOffset) || 0;

  // Convert to UTC minutes from day start
  const depUtc = dh * 60 + dm - depTz * 60;
  const arrUtc = ah * 60 + am + dayOff * 1440 - arrTz * 60;

  const diff = arrUtc - depUtc;
  return diff > 0 ? diff : null;
}

export function formatDuration(minutes) {
  if (!minutes) return null;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function formatDurationWithDays(minutes) {
  if (!minutes) return null;
  const totalMinutes = Math.floor(Number(minutes));
  if (!Number.isFinite(totalMinutes) || totalMinutes <= 0) return null;
  const days = Math.floor(totalMinutes / 1440);
  const hours = Math.floor((totalMinutes % 1440) / 60);
  const mins = totalMinutes % 60;
  return `${days}:${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
}

export function normalizeCurrencyCode(value) {
  const code = String(value || '').trim().toUpperCase();
  return /^[A-Z]{3}$/.test(code) ? code : '';
}

export function parseFareCurrency(value) {
  const raw = String(value || '').trim();
  const match = raw.match(/^([A-Za-z]{3})\s+(.+)$/);
  if (!match) return { fare_currency: '', fare: raw };
  return {
    fare_currency: normalizeCurrencyCode(match[1]),
    fare: match[2].trim(),
  };
}

export function formatFare(trip) {
  const fare = String(trip?.fare || '').trim();
  const currency = normalizeCurrencyCode(trip?.fare_currency);
  if (currency && fare) return `${currency} ${fare}`;
  return fare || currency;
}

export function parseKML(kmlText) {
  const parser = new DOMParser();
  const xmlDoc = parser.parseFromString(kmlText, 'text/xml');
  const coordinates = [];
  const coordElements = xmlDoc.getElementsByTagName('coordinates');
  for (let i = 0; i < coordElements.length; i++) {
    const text = coordElements[i].textContent.trim();
    const points = text.split(/\s+/).filter(Boolean);
    for (const point of points) {
      const parts = point.split(',');
      if (parts.length >= 2) {
        const lng = parseFloat(parts[0]);
        const lat = parseFloat(parts[1]);
        if (!isNaN(lat) && !isNaN(lng)) coordinates.push([lat, lng]);
      }
    }
  }
  return coordinates;
}
