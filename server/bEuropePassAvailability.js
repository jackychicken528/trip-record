// Eurostar pass-holder seat availability from B-Europe (SNCB International).
//
// B-Europe's Interrail/Eurail reservation page answers a train search with
// the pass fare per class, but only for the trains that still have pass-holder
// seats: sold-out trains are omitted. One search returns about five trains
// from the requested hour, so a whole day is swept hour by hour. Every sweep
// uses its own B-Europe session because the search state lives in that
// session's dossier.

const SITE = 'https://www.b-europe.com';
const PAGE_URL = `${SITE}/EN/Booking/Pass`;
const SEARCH_PATH = '/MVCUpdate/bEurope/BookingTrainSelection/ShowTrainSelectionOutbound';
const DEFAULT_DATASOURCE = '2b970ed4-16bd-4385-82a0-fc8c284eed59';
const DEFAULT_CHANNEL = '99425697-0ef8-4bbd-bffd-f658c7115007';
const USER_AGENT = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';

export const BEUROPE_PASS_PATH = '/api/trip-record/rail/eurostar-pass';
export const LONDON_CODE = 'GBSPX';
export const EUROSTAR_DESTINATION_CODES = ['FRPNO', 'BEBMI', 'NLASC'];
// Interrail is only sold to residents of Europe; the residence country only
// has to be valid for the pass, it does not change the pass-holder quota.
const PASS_CARDS = { 1: 'IR1', 2: 'IR2' };
const RESIDENCE_COUNTRY = 'GB';

const MINUTE = 60_000;
const LIMITS = [[MINUTE, 45], [60 * MINUTE, 600]];
const CACHE_TTL = 10 * MINUTE;
const MAX_CACHE_ENTRIES = 200;
const MAX_PARALLEL_UPSTREAM = 3;
const FIRST_HOUR = 5;
const LAST_HOUR = 22;
const MAX_SEARCHES_PER_SWEEP = 14;
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];

export class BEuropeError extends Error {
  constructor(message, status = 502, retryAfter = 0) {
    super(message);
    this.status = status;
    this.retryAfter = retryAfter;
  }
}

/** Validates `?from=&to=&date=YYYY-MM-DD&class=1|2`; one end must be London. */
export function passAvailabilityRequest(requestUrl) {
  const params = requestUrl.searchParams;
  const from = params.get('from') || '';
  const to = params.get('to') || '';
  const date = params.get('date') || '';
  const travelClass = Number(params.get('class'));
  const other = from === LONDON_CODE ? to : to === LONDON_CODE ? from : '';
  if (!EUROSTAR_DESTINATION_CODES.includes(other)) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(`${date}T00:00:00Z`))) return null;
  if (!PASS_CARDS[travelClass]) return null;
  return { from, to, date, travelClass };
}

/** "Tuesday 10 November 2026" → "2026-11-10". */
export function bEuropeDayDate(label) {
  const match = String(label || '').match(/(\d{1,2})\s+([A-Za-z]+)\.?\s+(\d{4})/);
  if (!match) return null;
  const monthName = match[2].toLowerCase();
  const month = MONTHS.findIndex(name => name.startsWith(monthName.slice(0, 3)));
  if (month < 0) return null;
  return `${match[3]}-${String(month + 1).padStart(2, '0')}-${match[1].padStart(2, '0')}`;
}

function connectionOffers(connection, travelClass) {
  const comfort = connection?.[travelClass === 1 ? 'firstClass' : 'secondClass'];
  return (comfort?.seat?.pages || []).flatMap(page => page?.connectionOffers || []);
}

function connectionLegs(connection) {
  for (const key of ['secondClass', 'firstClass']) {
    for (const page of connection?.[key]?.seat?.pages || []) {
      for (const offer of page?.connectionOffers || []) {
        const legs = offer?.getOfferDetailsResponse?.legs;
        if (Array.isArray(legs) && legs.length) return legs.filter(leg => !leg?.isWalk);
      }
    }
  }
  return [];
}

/**
 * Direct Eurostar trains on `date` from one B-Europe search response, with the
 * cheapest pass offer in the requested class. Trains on neighbouring days,
 * connections with changes and other operators are dropped.
 */
export function parseBEuropeConnections(payload, date, travelClass) {
  const days = payload?.trainSelectionZoneData?.trainSelectionData?.days;
  if (!Array.isArray(days)) return [];
  const trains = [];
  for (const day of days) {
    for (const connection of day?.connections || []) {
      const connectionDate = bEuropeDayDate(connection?.dayTitle || connection?.connectionSelectionDate || day?.dayLabel);
      if (connectionDate !== date || connection.transfers) continue;
      const legs = connectionLegs(connection);
      const label = legs.length === 1 ? String(legs[0]?.trainLabel || '') : '';
      const number = label.match(/^(?:EUR|EST|Eurostar)\s*(\d{4,5})$/i)?.[1];
      if (!number) continue;
      const offers = connectionOffers(connection, travelClass)
        .filter(offer => Number.isFinite(Number(offer?.price)));
      const cheapest = offers.reduce((best, offer) => (!best || Number(offer.price) < Number(best.price) ? offer : best), null);
      const status = connection.isNotBookableYet ? 'not-yet'
        : connection.isNotBookableSoldOut || !cheapest ? 'sold-out' : 'available';
      trains.push({
        train: number,
        departure: String(connection.departureTimeLabel || ''),
        arrival: String(connection.arrivalTimeLabel || ''),
        arrivalNextDay: Boolean(connection.arrivalOnNextDay),
        status,
        price: cheapest ? Number(cheapest.price) : null,
        priceLabel: cheapest?.priceLabel ? String(cheapest.priceLabel) : null,
        lowSeats: Boolean(cheapest?.lowSeat),
      });
    }
  }
  return trains;
}

function laterDateSeen(payload, date) {
  const days = payload?.trainSelectionZoneData?.trainSelectionData?.days || [];
  return days.some(day => (day?.connections || []).some(connection => {
    const value = bEuropeDayDate(connection?.dayTitle || connection?.connectionSelectionDate || day?.dayLabel);
    return value && value > date;
  }));
}

function hourOf(time) {
  const match = String(time).match(/^(\d{1,2}):\d{2}$/);
  return match ? Number(match[1]) : null;
}

function searchBody({ dossier, from, to, date, travelClass, hour }) {
  const [year, month, day] = date.split('-');
  return {
    timeDelta: 4000,
    sharedCacheDossierId: dossier,
    origin: from,
    destination: to,
    via: null,
    departurePreference: { date: `${day}/${month}/${year}`, time: hour, timePreference: 0 },
    travelType: 0,
    customerId: 'unknown',
    comfortClass: travelClass,
    ticketLanguage: null,
    maximumNumberOfTransfers: 0,
    onlyNonHighSpeedTrains: false,
    changeTimes: '0',
    partyMembers: [{
      passengerType: 'P', firstName: null, lastName: null, personId: null, displayName: '',
      reductCards: [{ code: PASS_CARDS[travelClass], residenceCountry: RESIDENCE_COUNTRY }],
      ftpCardsBirthDate: '', ftpCards: [], ftpCardBirthRequireMessage: '', canTravelALone: true,
      idCardNumber: null, telephone: null, emailAddress: null, gender: '0', birthDate: '', isGSE: false,
    }],
    captchaToken: null,
  };
}

function setCookies(headers) {
  const values = typeof headers.getSetCookie === 'function'
    ? headers.getSetCookie()
    : String(headers.get('set-cookie') || '').split(/,(?=[^;]+=)/);
  return values.map(value => value.split(';')[0].trim()).filter(Boolean);
}

export function createBEuropePassAvailability({ fetchImpl = fetch, now = Date.now } = {}) {
  const cache = new Map();
  const inFlight = new Map();
  let requests = [];
  let active = 0;
  const waiting = [];

  async function withSlot(task) {
    if (active >= MAX_PARALLEL_UPSTREAM) await new Promise(resolve => waiting.push(resolve));
    else active += 1;
    try {
      return await task();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else active -= 1;
    }
  }

  function reserveRequest() {
    const time = now();
    requests = requests.filter(at => at > time - 60 * MINUTE);
    for (const [window, limit] of LIMITS) {
      const inWindow = requests.filter(at => at > time - window);
      if (inWindow.length >= limit) {
        const retryAfter = Math.ceil((inWindow[inWindow.length - limit] + window - time) / 1000);
        throw new BEuropeError('B-Europe 查詢次數已達上限，請稍後再試。', 429, Math.max(1, retryAfter));
      }
    }
    requests.push(time);
  }

  async function upstream(url, init) {
    reserveRequest();
    try {
      return await withSlot(() => fetchImpl(url, { ...init, signal: AbortSignal.timeout(30_000) }));
    } catch {
      throw new BEuropeError('暫時無法連接 B-Europe，請稍後再試。');
    }
  }

  async function openSession() {
    const response = await upstream(PAGE_URL, { headers: { 'User-Agent': USER_AGENT, Accept: 'text/html' } });
    const html = await response.text();
    const dossier = html.match(/sharedCacheDossierId(?:&quot;|")\s*:\s*(?:&quot;|")([0-9a-f-]{36})/i)?.[1];
    if (!response.ok || !dossier) throw new BEuropeError('B-Europe 訂位頁面格式已變更，暫時無法查詢。');
    const channel = html.match(/channelId=([0-9a-f-]{36})/i)?.[1]
      || html.match(/&quot;h&quot;:&quot;([0-9a-f-]{36})/i)?.[1] || DEFAULT_CHANNEL;
    return {
      dossier,
      cookies: setCookies(response.headers).join('; '),
      searchUrl: `${SITE}${SEARCH_PATH}?lang=en&ds=${DEFAULT_DATASOURCE}&channelId=${channel}`,
    };
  }

  async function search(session, request, hour) {
    const response = await upstream(session.searchUrl, {
      method: 'POST',
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'application/json, text/javascript, */*; q=0.01',
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
        Referer: PAGE_URL,
        Origin: SITE,
        ...(session.cookies ? { Cookie: session.cookies } : {}),
      },
      body: JSON.stringify(searchBody({ ...request, dossier: session.dossier, hour })),
    });
    let payload = null;
    try { payload = await response.json(); } catch { /* reported below */ }
    if (!response.ok || !payload) throw new BEuropeError('B-Europe 暫時無法提供班次，請稍後再試。');
    if (payload.failure) {
      const message = (payload.errorInfos || []).map(info => info?.message || info?.text).find(Boolean);
      throw new BEuropeError(message ? `B-Europe：${String(message).replace(/<[^>]+>/g, '').slice(0, 200)}` : 'B-Europe 暫時無法提供班次，請稍後再試。');
    }
    return payload;
  }

  async function sweep(request) {
    const session = await openSession();
    const trains = new Map();
    let hour = FIRST_HOUR;
    let complete = false;
    for (let count = 0; count < MAX_SEARCHES_PER_SWEEP; count += 1) {
      const payload = await search(session, request, hour);
      const found = parseBEuropeConnections(payload, request.date, request.travelClass);
      for (const train of found) {
        if (!trains.has(train.train)) trains.set(train.train, train);
      }
      const lastHour = Math.max(-1, ...found.map(train => hourOf(train.departure) ?? -1));
      if (laterDateSeen(payload, request.date) || hour >= LAST_HOUR) {
        complete = true;
        break;
      }
      hour = found.length ? Math.max(hour + 1, lastHour) : hour + 2;
      if (hour > LAST_HOUR) {
        complete = true;
        break;
      }
    }
    return {
      ...request,
      complete,
      fetchedAt: new Date(now()).toISOString(),
      trains: [...trains.values()].sort((a, b) => a.departure.localeCompare(b.departure)),
    };
  }

  return {
    async handle(requestUrl) {
      const request = passAvailabilityRequest(requestUrl);
      if (!request) return { status: 400, body: { error: 'Invalid Eurostar pass availability request' } };
      const key = `${request.from}-${request.to}-${request.date}-${request.travelClass}`;
      const time = now();
      const cached = cache.get(key);
      if (cached && cached.expiresAt > time) return { status: 200, body: cached.body };
      let pending = inFlight.get(key);
      if (!pending) {
        pending = sweep(request).finally(() => inFlight.delete(key));
        inFlight.set(key, pending);
      }
      try {
        const body = await pending;
        cache.set(key, { body, expiresAt: now() + CACHE_TTL });
        for (const [entryKey, entry] of cache) {
          if (cache.size <= MAX_CACHE_ENTRIES && entry.expiresAt > time) break;
          cache.delete(entryKey);
        }
        return { status: 200, body };
      } catch (error) {
        if (error instanceof BEuropeError) {
          return { status: error.status, retryAfter: error.retryAfter, body: { error: error.message } };
        }
        throw error;
      }
    },
  };
}
