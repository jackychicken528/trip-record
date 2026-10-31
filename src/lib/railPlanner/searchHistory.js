// Recent rail searches are kept on the account's TripSettings record so they
// follow the user across devices; only the newest entries are retained.
export const RAIL_SEARCH_HISTORY_LIMIT = 10;

function stationOnly(station) {
    if (!station?.id)
        return null;
    const { stopoverMinutes: _stopoverMinutes, departureTime: _departureTime, resumeStation: _resumeStation, ...rest } = station;
    return rest;
}
export function searchHistoryKey({ origin, destination, vias = [] }) {
    return JSON.stringify([
        origin?.id ?? null,
        ...vias.map((via) => (via.resumeStation?.id ? [via.id, via.resumeStation.id] : via.id)),
        destination?.id ?? null,
    ]);
}
export function searchHistoryEntry({ origin, destination, vias = [], date, time, arrivalMode }, now = new Date()) {
    return {
        origin: stationOnly(origin),
        destination: stationOnly(destination),
        vias: vias.map((via) => ({
            ...stationOnly(via),
            ...(via.departureTime ? { departureTime: via.departureTime } : { stopoverMinutes: via.stopoverMinutes ?? 0 }),
            ...(via.resumeStation?.id ? { resumeStation: stationOnly(via.resumeStation) } : {}),
        })),
        date,
        time,
        arrivalMode: Boolean(arrivalMode),
        searched_at: now.toISOString(),
    };
}
export function validSearchHistory(history) {
    return (Array.isArray(history) ? history : [])
        .filter((entry) => entry?.origin?.id && entry?.destination?.id && Array.isArray(entry.vias));
}
export function withSearchHistoryEntry(history, entry, limit = RAIL_SEARCH_HISTORY_LIMIT) {
    const key = searchHistoryKey(entry);
    return [entry, ...validSearchHistory(history).filter((item) => searchHistoryKey(item) !== key)].slice(0, limit);
}
export function withoutSearchHistoryEntry(history, entry) {
    const key = searchHistoryKey(entry);
    return validSearchHistory(history).filter((item) => searchHistoryKey(item) !== key);
}
// A past date cannot be searched again: keep the stored date while it is
// still upcoming, otherwise use the form's date (or today when that has passed).
export function historySearchDate(entry, today, formDate) {
    if (entry.date && entry.date >= today)
        return entry.date;
    return formDate && formDate >= today ? formDate : today;
}
