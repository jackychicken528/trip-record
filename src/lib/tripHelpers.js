export const DEFAULT_CATEGORIES = [
  { name: '航空', color: '#60a5fa', icon: 'plane', is_default: true },
  { name: '新幹線', color: '#f472b6', icon: 'train-fast', is_default: true },
  { name: '特急', color: '#fb923c', icon: 'train', is_default: true },
  { name: '急行', color: '#a78bfa', icon: 'train', is_default: true },
  { name: '快速', color: '#34d399', icon: 'train', is_default: true },
  { name: '普通', color: '#94a3b8', icon: 'train', is_default: true },
  { name: '地鐵', color: '#22d3ee', icon: 'metro', is_default: true },
  { name: '輕軌', color: '#a3e635', icon: 'tram', is_default: true },
  { name: '巴士', color: '#fbbf24', icon: 'bus', is_default: true },
  { name: '渡輪', color: '#38bdf8', icon: 'ferry', is_default: true },
  { name: '其他', color: '#e2e8f0', icon: 'circle', is_default: true },
  { name: '住宿', color: '#f59e0b', icon: 'hotel', is_default: true },
  { name: '觀光', color: '#10b981', icon: 'attraction', is_default: true },
];

export const MAP_STYLES = {
  default: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
  dark: 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png',
  plain: 'https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png',
  satellite: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
};

export const MAP_STYLE_LABELS = {
  default: '預設',
  dark: '深色',
  plain: '簡約',
  satellite: '衛星',
};

const ALWAYS_PRESENT = [
  { name: '住宿', color: '#f59e0b', icon: 'hotel', is_default: true },
  { name: '觀光', color: '#10b981', icon: 'attraction', is_default: true },
];

export function getCategories(settings) {
  const base = (settings?.categories && settings.categories.length > 0)
    ? settings.categories
    : DEFAULT_CATEGORIES;
  // Always ensure hotel/attraction are present
  const names = new Set(base.map(c => c.name));
  const merged = [...base];
  ALWAYS_PRESENT.forEach(c => { if (!names.has(c.name)) merged.push(c); });
  return merged;
}

export function getCategoryColor(category, settings) {
  const cats = getCategories(settings);
  const found = cats.find(c => c.name === category);
  if (found) return found.color;
  return '#94a3b8';
}

export function getCategoryIcon(category, settings) {
  const cats = getCategories(settings);
  const found = cats.find(c => c.name === category);
  return found?.icon || 'circle';
}

export function isFutureTrip(trip) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const tripDate = new Date(trip.date);
  return tripDate >= today;
}

export function daysFromNow(dateStr) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const d = new Date(dateStr);
  d.setHours(0, 0, 0, 0);
  return Math.round((d - today) / (1000 * 60 * 60 * 24));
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
