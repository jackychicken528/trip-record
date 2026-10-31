import tzlookup from '@photostructure/tz-lookup';

// Transitous has no pass data, so coverage is inferred from where a service
// runs and who operates it. Eurail timetable checks replace these guesses
// whenever the same train is found there (see eurailEnrichment.js).

// Countries in the Eurail Global Pass network. Liechtenstein and Monaco are
// served by the neighbouring national operators.
export const EURAIL_COUNTRIES = new Set([
    'AT', 'BE', 'BA', 'BG', 'HR', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GB', 'GR', 'HU', 'IE', 'IT', 'LV',
    'LT', 'LU', 'ME', 'NL', 'MK', 'NO', 'PL', 'PT', 'RO', 'RS', 'SK', 'SI', 'ES', 'SE', 'CH', 'TR', 'LI', 'MC',
]);

// tz-lookup follows country borders in Europe, so its zone identifies the country.
const ZONE_COUNTRIES = {
    'Europe/Vienna': 'AT', 'Europe/Brussels': 'BE', 'Europe/Sarajevo': 'BA', 'Europe/Sofia': 'BG',
    'Europe/Zagreb': 'HR', 'Europe/Prague': 'CZ', 'Europe/Copenhagen': 'DK', 'Europe/Tallinn': 'EE',
    'Europe/Helsinki': 'FI', 'Europe/Mariehamn': 'FI', 'Europe/Paris': 'FR', 'Europe/Berlin': 'DE',
    'Europe/Busingen': 'DE', 'Europe/London': 'GB', 'Europe/Athens': 'GR', 'Europe/Budapest': 'HU',
    'Europe/Dublin': 'IE', 'Europe/Rome': 'IT', 'Europe/Riga': 'LV', 'Europe/Vilnius': 'LT',
    'Europe/Luxembourg': 'LU', 'Europe/Podgorica': 'ME', 'Europe/Amsterdam': 'NL', 'Europe/Skopje': 'MK',
    'Europe/Oslo': 'NO', 'Europe/Warsaw': 'PL', 'Europe/Lisbon': 'PT', 'Atlantic/Madeira': 'PT',
    'Atlantic/Azores': 'PT', 'Europe/Bucharest': 'RO', 'Europe/Belgrade': 'RS', 'Europe/Bratislava': 'SK',
    'Europe/Ljubljana': 'SI', 'Europe/Madrid': 'ES', 'Africa/Ceuta': 'ES', 'Atlantic/Canary': 'ES',
    'Europe/Stockholm': 'SE', 'Europe/Zurich': 'CH', 'Europe/Istanbul': 'TR', 'Europe/Vaduz': 'LI',
    'Europe/Monaco': 'MC', 'Europe/San_Marino': 'SM', 'Europe/Vatican': 'VA', 'Europe/Andorra': 'AD',
    'Europe/Gibraltar': 'GI', 'Europe/Tirane': 'AL', 'Europe/Chisinau': 'MD', 'Europe/Kyiv': 'UA',
    'Europe/Kiev': 'UA', 'Europe/Uzhgorod': 'UA', 'Europe/Zaporozhye': 'UA', 'Europe/Simferopol': 'UA',
    'Europe/Minsk': 'BY', 'Europe/Moscow': 'RU', 'Europe/Kaliningrad': 'RU', 'Europe/Malta': 'MT',
    'Asia/Nicosia': 'CY', 'Asia/Famagusta': 'CY', 'Atlantic/Reykjavik': 'IS', 'Europe/Guernsey': 'GG',
    'Europe/Jersey': 'JE', 'Europe/Isle_of_Man': 'IM', 'Asia/Tbilisi': 'GE', 'Asia/Yerevan': 'AM',
    'Asia/Baku': 'AZ',
};

export function timeZoneAt(geocoordinates) {
    const { lat, lon } = geocoordinates ?? {};
    if (typeof lat !== 'number' || typeof lon !== 'number')
        return null;
    try {
        return tzlookup(lat, lon);
    }
    catch {
        return null;
    }
}
export function countryCodeAt(geocoordinates) {
    return ZONE_COUNTRIES[timeZoneAt(geocoordinates)] ?? null;
}
const countryNames = new Map();
export function countryNameForCode(code) {
    if (!code || !/^[A-Z]{2}$/i.test(code))
        return '';
    const upper = code.toUpperCase();
    if (!countryNames.has(upper)) {
        let name = upper;
        try {
            name = new Intl.DisplayNames(['en'], { type: 'region' }).of(upper) ?? upper;
        }
        catch {
            // Keep the ISO code when the runtime has no region names.
        }
        countryNames.set(upper, name);
    }
    return countryNames.get(upper);
}

// Operators whose trains Eurail does not accept, checked against the Eurail
// timetable (which marks them INVALID or does not list them) in October 2026.
// A rule with `countries` applies only there, because the same brand or group
// is covered elsewhere (OUIGO France, Arriva in Great Britain).
// Not listed because Eurail accepts them with a reservation: WESTbahn, OUIGO
// France, iryo, RegioJet, Leo Express and Snälltåget.
export const NOT_COVERED_OPERATORS = [
    { id: 'flixtrain', pattern: /flix\s*train|^flx\b/i, reason: 'FlixTrain 不接受 Eurail 通行證。' },
    { id: 'ouigo-es', countries: ['ES'], pattern: /\bouigo\b/i, reason: 'OUIGO España 不接受 Eurail 通行證。' },
    { id: 'italo', pattern: /\bitalo\b|nuovo trasporto viaggiatori|\bntv\b/i, reason: 'Italo 私營高鐵不接受 Eurail 通行證。' },
    { id: 'arenaways', pattern: /arenaways/i, reason: 'Arenaways 不接受 Eurail 通行證。' },
    { id: 'flytoget', pattern: /flytoget/i, reason: 'Flytoget 機場快線不接受 Eurail 通行證。' },
    { id: 'fertagus', pattern: /fertagus/i, reason: 'Fertagus 不接受 Eurail 通行證。' },
    { id: 'euskotren', pattern: /euskotren/i, reason: 'Euskotren 地區鐵路不接受 Eurail 通行證。' },
    { id: 'fgc', pattern: /ferrocarrils de la generalitat de catalunya|ferrocarils de la generalitat|\bfgc\b/i, reason: 'FGC 地區鐵路不接受 Eurail 通行證。' },
    { id: 'fgv', pattern: /ferrocarrils de la generalitat valenciana|\bfgv\b|metrovalencia/i, reason: 'FGV 地區鐵路不接受 Eurail 通行證。' },
    { id: 'sfm', pattern: /serveis ferroviaris de mallorca|\bsfm\b/i, reason: 'SFM 地區鐵路不接受 Eurail 通行證。' },
    { id: 'eav', pattern: /circumvesuviana|ente autonomo volturno|\beav\b/i, reason: 'EAV／Circumvesuviana 不接受 Eurail 通行證。' },
    { id: 'mountain', pattern: /jungfraubahn|wengernalp|gornergrat|pilatus|rigi\s*bahn|brienz.?rothorn|zugspitz|harzer schmalspur/i, reason: '登山鐵路一般只為通行證持有人提供折扣，需另購車票。' },
    { id: 'nl-regional', countries: ['NL'], pattern: /arriva|keolis|blauwnet|qbuzz|breng|connexxion/i, reason: '荷蘭私營區域列車不接受 Eurail 通行證。' },
    { id: 'cz-arriva', countries: ['CZ', 'SK'], pattern: /arriva/i, reason: 'Arriva 捷克／斯洛伐克列車不接受 Eurail 通行證。' },
];

// Trains where Eurail pass holders must pay for a seat reservation.
const RESERVATION_REQUIRED = /eurostar|\best\b|\btgv\b|inoui|lyria|\bouigo\b|\bave\b|avlo|alvia|euromed|\biryo\b|freccia|\bfr\b|\bfa\b|\bfb\b|nightjet|\bnj\b|euronight|\ben\b|sleeper|intercity notte|\bicn\b|\beip\b|regio\s*jet|leo\s*express|sn[äa]llt[åa]get|snabbt[åa]g|glacier express|bernina express/i;
const ITALIAN_INTERCITY = /^(ic|intercity)\b/i;

export const RAIL_MODES = new Set([
    'HIGHSPEED_RAIL', 'LONG_DISTANCE', 'NIGHT_RAIL', 'REGIONAL_RAIL', 'REGIONAL_FAST_RAIL', 'SUBURBAN', 'RAIL',
]);
export function isRailMode(mode) {
    return RAIL_MODES.has(mode);
}

function serviceText(leg) {
    const transport = leg.transport ?? {};
    return [transport.type, transport.code, transport.operatorName, transport.line, leg.trainType]
        .filter(Boolean)
        .join(' ');
}

// Returns { status, reason, reservation } where status is 'covered',
// 'not-covered' or 'separate-ticket' (city transport, coaches, flights).
/**
 * @param {any} leg
 * @param {{ motisReservation?: string }} [options]
 */
export function assessPassCoverage(leg, { motisReservation } = {}) {
    const mode = leg.transport?.mode;
    if (mode && !isRailMode(mode)) {
        return {
            status: 'separate-ticket',
            reason: mode === 'FERRY'
                ? '渡輪一般需另購船票，部分航線為通行證持有人提供折扣。'
                : '市內交通、巴士及航班一般不包括在 Eurail 通行證內，需另購車票。',
            reservation: 'NO_RESERVATION',
        };
    }
    const countries = [countryCodeAt(leg.start?.geocoordinates), countryCodeAt(leg.end?.geocoordinates)];
    const outside = countries.find((code) => code && !EURAIL_COUNTRIES.has(code));
    if (outside) {
        return {
            status: 'not-covered',
            reason: '此列車駛出 Eurail 通行證國家範圍：{0}。',
            country: countryNameForCode(outside),
            reservation: 'INVALID',
        };
    }
    const text = serviceText(leg);
    const operatorRule = NOT_COVERED_OPERATORS.find((rule) => rule.pattern.test(text)
        && (!rule.countries || countries.some((code) => rule.countries.includes(code))));
    if (operatorRule)
        return { status: 'not-covered', reason: operatorRule.reason, rule: operatorRule.id, reservation: 'INVALID' };
    const italianIntercity = countries.includes('IT') && ITALIAN_INTERCITY.test(leg.transport?.type ?? '');
    const required = motisReservation === 'COMPULSORY'
        || mode === 'NIGHT_RAIL'
        || RESERVATION_REQUIRED.test(text)
        || italianIntercity;
    return { status: 'covered', reason: '', reservation: required ? 'REQUIRED' : 'NO_RESERVATION' };
}
