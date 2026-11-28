// Station name clean-up and de-duplication shared by rail saves and the
// dashboard. Timetable feeds name one station several ways ("Bruxelles-Midi",
// "Bruxelles Midi", "Anvers Central", "Antwerpen Centraal"), which would
// otherwise count as different places. Node-compatible: no DOM, no aliases.

const ST_PANCRAS = 'London St Pancras Intl';
const SPECIAL_CATEGORIES = new Set(['住宿', '觀光']);
const SPECIAL_MAIN_IDS = new Set(['main-hotel', 'main-attraction']);
const MAIN_GROUPS = { 'main-air': 'air', 'main-bus': 'bus', 'main-water': 'water' };
const ICON_GROUPS = { plane: 'air', bus: 'bus', ferry: 'water' };
// Different names this close together (same station group) are one station.
const SAME_STATION_METERS = 150;
// Names that only differ in punctuation, case or a "London" prefix may sit
// further apart, because feeds place the stop at different platforms.
const SAME_NAME_METERS = 2000;

export function comparableName(value) {
  return String(value ?? '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/['’.]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

// "St-Pancras-International", "St. Pancras – Int’l" and "London St Pancras
// International" all become "London St Pancras Intl". Other stations keep
// their hyphens ("Aix-en-Provence TGV", "Bruxelles-Midi").
export function stPancrasName(value) {
  const key = comparableName(value).replace(/\s+(?:rail\s+)?station$/, '').replace(/^london\s+/, '');
  return /^st pancras(?: int(?:ernationa)?l| intl)?$/.test(key) ? ST_PANCRAS : null;
}

// Saved station names keep letters, numbers, spaces and hyphens.
export function cleanStationName(name) {
  const stPancras = stPancrasName(name);
  if (stPancras) return stPancras;
  return String(name ?? '').replace(/[‐-―−]/g, '-')
    .replace(/[^\p{L}\p{M}\p{N}\s-]/gu, '').replace(/\s+/g, ' ')
    .replace(/(^[\s-]+|[\s-]+$)/g, '').replace(/\s-\s/g, ' - ').trim();
}

function isSpecialTrip(trip) {
  return SPECIAL_CATEGORIES.has(trip?.category) || SPECIAL_MAIN_IDS.has(trip?.main_category_id);
}

// Airports, bus stops and piers stay apart from stations; every rail type
// (custom ones included) shares stations. `icon` is the trip's main type icon
// when the caller resolved it.
export function stationGroup(trip, icon) {
  return ICON_GROUPS[icon] || MAIN_GROUPS[trip?.main_category_id]
    || (trip?.category === '航空' ? 'air' : 'rail');
}

function words(name) {
  return new Set(name.split(' ').filter(Boolean));
}

// "Kings Cross St Pancras" (Underground) contains "Kings Cross" (mainline):
// a name that extends another nearby name is a different station.
function extendsOther(first, second) {
  const [a, b] = [words(first), words(second)];
  const [small, large] = a.size <= b.size ? [a, b] : [b, a];
  return small.size < large.size && [...small].every(word => large.has(word));
}

function distanceMeters(first, second) {
  const radians = degrees => degrees * Math.PI / 180;
  const dLat = radians(second.lat - first.lat);
  const dLng = radians(second.lng - first.lng);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(radians(first.lat)) * Math.cos(radians(second.lat)) * Math.sin(dLng / 2) ** 2;
  return 6371000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function endpoint(trip, side, groupOf) {
  const name = String(trip?.[`${side}_station`] ?? '').trim();
  if (!name) return null;
  const lat = Number(trip[`${side}_lat`]);
  const lng = Number(trip[`${side}_lng`]);
  const hasPoint = trip[`${side}_lat`] !== null && trip[`${side}_lat`] !== undefined && trip[`${side}_lat`] !== ''
    && Number.isFinite(lat) && Number.isFinite(lng) && !(lat === 0 && lng === 0);
  return { name, group: groupOf ? groupOf(trip) : stationGroup(trip), country: String(trip[`${side}_country`] || '').toUpperCase(),
    id: trip[`${side}_station_id`] ? String(trip[`${side}_station_id`]) : '', point: hasPoint ? { lat, lng } : null };
}

function sameCountry(first, second) {
  return !first.country || !second.country || first.country === second.country;
}

function sameStation(first, second) {
  if (first.group !== second.group || !sameCountry(first, second)) return false;
  if (first.ids.size && [...first.ids].some(id => second.ids.has(id))) return true;
  const firstName = first.comparable.replace(/^london /, '');
  const secondName = second.comparable.replace(/^london /, '');
  const sameName = firstName !== '' && firstName === secondName;
  if (!first.point || !second.point) return sameName;
  const meters = distanceMeters(first.point, second.point);
  if (sameName) return meters <= SAME_NAME_METERS;
  return meters <= SAME_STATION_METERS && !extendsOther(firstName, secondName);
}

// Builds a resolver over existing trips. `resolve(trip, side)` returns the
// name most trips already use for that station, or the trip's own name.
// `groupOf(trip)` may replace the default transport grouping.
/**
 * @param {any[]} [trips]
 * @param {{ groupOf?: (trip: any) => string }} [options]
 */
export function stationNameResolver(trips = [], { groupOf } = {}) {
  const nodes = new Map();
  for (const trip of trips) {
    if (!trip || trip.trashed_at || isSpecialTrip(trip)) continue;
    for (const side of ['departure', 'arrival']) {
      const point = endpoint(trip, side, groupOf);
      if (!point) continue;
      const key = `${point.group}\u0000${point.country}\u0000${point.name}`;
      const node = nodes.get(key) || { key, name: point.name, comparable: comparableName(point.name), group: point.group,
        country: point.country, ids: new Set(), count: 0, latSum: 0, lngSum: 0, points: 0, point: null };
      node.count += 1;
      if (point.id) node.ids.add(point.id);
      if (point.point) { node.latSum += point.point.lat; node.lngSum += point.point.lng; node.points += 1; }
      nodes.set(key, node);
    }
  }
  const list = [...nodes.values()];
  list.forEach(node => { node.point = node.points ? { lat: node.latSum / node.points, lng: node.lngSum / node.points } : null; });
  const parent = new Map(list.map(node => [node, node]));
  const root = node => { while (parent.get(node) !== node) { parent.set(node, parent.get(parent.get(node))); node = parent.get(node); } return node; };
  for (let first = 0; first < list.length; first += 1) {
    for (let second = first + 1; second < list.length; second += 1) {
      if (sameStation(list[first], list[second])) parent.set(root(list[first]), root(list[second]));
    }
  }
  const clusters = new Map();
  list.forEach(node => { const top = root(node); clusters.set(top, [...(clusters.get(top) || []), node]); });
  const canonical = new Map();
  for (const members of clusters.values()) {
    // The most used name wins; ties go to the longer ("London Paddington"),
    // then the hyphenated ("Bruxelles-Midi") name.
    const rank = node => [node.count, node.name.length, (node.name.match(/-/g) || []).length];
    const better = (node, winner) => {
      const [a, b] = [rank(node), rank(winner)];
      const index = a.findIndex((value, position) => value !== b[position]);
      return index >= 0 ? a[index] > b[index] : node.name.localeCompare(winner.name) < 0;
    };
    const best = members.reduce((winner, node) => (better(node, winner) ? node : winner));
    members.forEach(node => canonical.set(node, best.name));
  }

  return function resolve(trip, side) {
    const point = endpoint(trip, side, groupOf);
    if (!point || isSpecialTrip(trip)) return trip?.[`${side}_station`];
    const exact = nodes.get(`${point.group}\u0000${point.country}\u0000${point.name}`);
    if (exact) return canonical.get(exact);
    const probe = { ...point, ids: new Set(point.id ? [point.id] : []), comparable: comparableName(point.name) };
    let match = null;
    let matchDistance = Infinity;
    for (const node of list) {
      if (!sameStation(probe, node)) continue;
      const distance = probe.point && node.point ? distanceMeters(probe.point, node.point) : 0;
      if (distance < matchDistance) { match = node; matchDistance = distance; }
    }
    return match ? canonical.get(match) : point.name;
  };
}

// Returns the trips with every station variant renamed to its common name.
/**
 * @param {any[]} [trips]
 * @param {{ groupOf?: (trip: any) => string }} [options]
 */
export function unifyStationNames(trips = [], options = {}) {
  const resolve = stationNameResolver(trips, options);
  return trips.map(trip => {
    if (!trip || trip.trashed_at || isSpecialTrip(trip)) return trip;
    const departure = resolve(trip, 'departure');
    const arrival = resolve(trip, 'arrival');
    return departure === trip.departure_station && arrival === trip.arrival_station
      ? trip : { ...trip, departure_station: departure, arrival_station: arrival };
  });
}
