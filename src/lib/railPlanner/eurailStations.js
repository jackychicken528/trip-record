import { API_BASE } from './constants.js';

// Eurail addresses stations by its own numeric IDs. Transitous stations are
// matched to the nearest Eurail station that a name search returns.
const MAX_MATCH_DISTANCE_KM = 2;
const cache = new Map();

export function isEurailStation(station) {
    return Boolean(station?.id) && station.provider !== 'transitous';
}
function distanceKm(first, second) {
    if (!first || !second)
        return Infinity;
    const radians = (degrees) => degrees * Math.PI / 180;
    const dLat = radians(second.lat - first.lat);
    const dLon = radians(second.lon - first.lon);
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(radians(first.lat)) * Math.cos(radians(second.lat)) * Math.sin(dLon / 2) ** 2;
    return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}
// Transitous often drops the "London" prefix from the London termini. Results
// show the prefixed name and Eurail's name search needs it; Eurail calls St
// Pancras "London St Pancras Intl". Returns null when the name stays as it is.
const LONDON_CENTRE = { lat: 51.5074, lon: -0.1278 };
const LONDON_RADIUS_KM = 20;
const LONDON_TERMINI = new Set([
    'blackfriars', 'cannon street', 'charing cross', 'euston', 'fenchurch street', 'kings cross',
    'liverpool street', 'marylebone', 'moorgate', 'paddington', 'victoria', 'waterloo', 'waterloo east',
]);
export function londonTerminusName(value, geocoordinates) {
    const name = String(value ?? '').trim();
    const key = name.toLowerCase()
        .replace(/['’.]/g, '')
        .replace(/-/g, ' ')
        .replace(/\b(?:rail\s+)?station$/, '')
        .replace(/^london\s+/, '')
        .replace(/\s+/g, ' ')
        .trim();
    if (/^st pancras(?: international| intl)?$/.test(key))
        return name === 'London St Pancras Intl' ? null : 'London St Pancras Intl';
    // Names such as Victoria also exist elsewhere, so the others need coordinates.
    if (!LONDON_TERMINI.has(key) || distanceKm(geocoordinates, LONDON_CENTRE) > LONDON_RADIUS_KM)
        return null;
    const base = name.replace(/\s+(?:rail\s+)?station$/i, '');
    return /^london\b/i.test(base) ? null : `London ${base}`;
}
export function eurailNameQueries(value, geocoordinates) {
    const name = String(value ?? '').replace(/\s*\([^()]*\)\s*$/, '').trim();
    const shortened = name
        .replace(/\bHauptbahnhof\b/gi, 'Hbf')
        .replace(/\b(?:International|Intl)\b/gi, '')
        .replace(/\s+/g, ' ')
        .trim();
    const beforeComma = name.split(',')[0].trim();
    const words = name.replace(/[^\p{L}\p{N}\s'-]+/gu, ' ').trim().split(/\s+/);
    return [...new Set([londonTerminusName(name, geocoordinates) ?? name, name, shortened, beforeComma, words.slice(0, 2).join(' '), words[0]])]
        .filter(Boolean)
        .filter((query) => query.length >= 2);
}
export function nearestEurailStation(candidates, geocoordinates) {
    let best = null;
    for (const candidate of Array.isArray(candidates) ? candidates : []) {
        if (!candidate?.id || candidate.trainStation === false)
            continue;
        const distance = distanceKm(candidate.geocoordinates, geocoordinates);
        if (distance <= MAX_MATCH_DISTANCE_KM && (!best || distance < best.distance))
            best = { station: candidate, distance };
    }
    return best?.station ?? null;
}
async function lookup(station, signal, fetchImpl) {
    for (const input of eurailNameQueries(station.station, station.geocoordinates)) {
        const params = new URLSearchParams({ input, results: '10' });
        const response = await fetchImpl(`${API_BASE}/locations?${params}`, { signal });
        if (!response.ok)
            continue;
        const match = nearestEurailStation(await response.json(), station.geocoordinates);
        if (match)
            return match;
    }
    return null;
}
/**
 * @param {any} station
 * @param {{ signal?: AbortSignal, fetchImpl?: typeof fetch }} [options]
 */
export async function resolveEurailStation(station, { signal, fetchImpl = fetch } = {}) {
    if (!station)
        return null;
    if (isEurailStation(station))
        return station;
    if (!station.geocoordinates)
        return null;
    const key = station.id || `${station.station}|${station.geocoordinates.lat}|${station.geocoordinates.lon}`;
    if (!cache.has(key)) {
        cache.set(key, lookup(station, signal, fetchImpl).catch((error) => {
            cache.delete(key);
            throw error;
        }));
    }
    return cache.get(key);
}
