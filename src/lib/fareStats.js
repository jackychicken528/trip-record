import { t } from './i18n.js';
import { normalizeCurrencyCode } from './tripHelpers.js';

const CACHE_PREFIX = 'trip-record-fx-rate:v1';
const FRANKFURTER_BASE_URL = 'https://api.frankfurter.dev/v2';

function getDefaultCacheStorage() {
  try {
    if (typeof window !== 'undefined') return window.localStorage;
  } catch { /* Conversion can proceed when browser storage is unavailable. */ }
  return null;
}

function roundMoney(value) {
  return Math.round((Number(value) || 0) * 100) / 100;
}

function makeRateCacheKey(date, from, to) {
  return `${CACHE_PREFIX}:${date}:${from}:${to}`;
}

function getRateFromPayload(payload, from, to) {
  if (typeof payload?.rate === 'number') return payload.rate;
  if (typeof payload?.amount === 'number' && payload.amount !== 0) return payload.amount;
  if (typeof payload?.rates?.[to] === 'number') return payload.rates[to];
  if (typeof payload?.rates?.[from] === 'number' && payload.rates[from] !== 0) return 1 / payload.rates[from];
  return null;
}

async function fetchHistoricalRate(date, from, to, fetchImpl) {
  const query = new URLSearchParams({ date });
  const response = await fetchImpl(`${FRANKFURTER_BASE_URL}/rate/${from}/${to}?${query.toString()}`, {
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) {
    throw new Error(`Exchange rate request failed: ${response.status}`);
  }
  const payload = await response.json();
  const rate = getRateFromPayload(payload, from, to);
  if (!Number.isFinite(rate) || rate <= 0) {
    throw new Error(`Exchange rate missing for ${from}/${to} on ${date}`);
  }
  return rate;
}

async function getHistoricalRate(date, from, to, options = {}) {
  if (from === to) return 1;

  const cacheStorage = options.cacheStorage ?? getDefaultCacheStorage();
  const cacheKey = makeRateCacheKey(date, from, to);
  let cached;
  try { cached = cacheStorage?.getItem(cacheKey); } catch { /* Cache reads are optional. */ }
  if (cached) {
    const parsed = Number(cached);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }

  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  if (!fetchImpl) throw new Error('Fetch is not available for exchange rates.');

  const rate = await fetchHistoricalRate(date, from, to, fetchImpl);
  try { cacheStorage?.setItem(cacheKey, String(rate)); } catch { /* Cache writes are optional. */ }
  return rate;
}

export function parseFareAmount(value) {
  const raw = String(value ?? '').trim();
  if (!raw) return null;

  const match = raw.match(/[-+]?\d[\d,]*(?:\.\d+)?/);
  if (!match) return null;

  const amount = Number(match[0].replace(/,/g, ''));
  return Number.isFinite(amount) ? amount : null;
}

export async function convertTripFares(trips, baseCurrency = 'JPY', options = {}) {
  const targetCurrency = normalizeCurrencyCode(baseCurrency) || 'JPY';
  const ratePromises = new Map();
  const rows = [];
  const excluded = [];

  for (const trip of trips || []) {
    const amount = parseFareAmount(trip?.fare);
    const fromCurrency = normalizeCurrencyCode(trip?.fare_currency);
    const date = String(trip?.date || '').slice(0, 10);

    if (amount === null || !fromCurrency || !date) {
      excluded.push({ trip, reason: 'missing-fare' });
      continue;
    }

    const rateKey = `${date}:${fromCurrency}:${targetCurrency}`;
    if (!ratePromises.has(rateKey)) {
      ratePromises.set(rateKey, getHistoricalRate(date, fromCurrency, targetCurrency, options));
    }

    rows.push({ trip, amount, fromCurrency, targetCurrency, date, rateKey });
  }

  const rates = new Map();
  await Promise.all([...ratePromises.entries()].map(async ([key, promise]) => {
    try { rates.set(key, await promise); } catch { rates.set(key, null); }
  }));

  const convertedTrips = rows.flatMap(row => {
    const rate = rates.get(row.rateKey);
    if (rate === null) {
      excluded.push({ trip: row.trip, reason: 'exchange-rate-unavailable' });
      return [];
    }
    const convertedAmount = roundMoney(row.amount * rate);
    return [{ ...row, rate, convertedAmount }];
  });

  const byCategoryMap = new Map();
  const byMonthMap = new Map();
  const byYearMap = new Map();
  let total = 0;

  convertedTrips.forEach(row => {
    total += row.convertedAmount;
    const category = options.getCategory?.(row.trip) || row.trip.category || t("未分類");
    const month = row.date.slice(0, 7);
    const year = row.date.slice(0, 4);
    byCategoryMap.set(category, (byCategoryMap.get(category) || 0) + row.convertedAmount);
    byMonthMap.set(month, (byMonthMap.get(month) || 0) + row.convertedAmount);
    byYearMap.set(year, (byYearMap.get(year) || 0) + row.convertedAmount);
  });

  const categoryRows = [...byCategoryMap.entries()]
    .map(([category, amount]) => ({ category, amount: roundMoney(amount) }))
    .sort((a, b) => b.amount - a.amount);
  const byMonth = [...byMonthMap.entries()]
    .map(([month, amount]) => ({ month, amount: roundMoney(amount) }))
    .sort((a, b) => a.month.localeCompare(b.month));
  const byYear = [...byYearMap.entries()]
    .map(([year, amount]) => ({ year, amount: roundMoney(amount) }))
    .sort((a, b) => a.year.localeCompare(b.year));

  return {
    baseCurrency: targetCurrency,
    total: roundMoney(total),
    average: convertedTrips.length ? roundMoney(total / convertedTrips.length) : 0,
    includedCount: convertedTrips.length,
    excludedCount: excluded.length,
    excluded,
    conversionFailedCount: excluded.filter(row => row.reason === 'exchange-rate-unavailable').length,
    convertedTrips,
    byCategory: categoryRows,
    byMonth,
    byYear,
    source: 'Frankfurter historical rates',
  };
}
