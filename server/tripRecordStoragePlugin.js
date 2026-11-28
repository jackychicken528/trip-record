import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createUkRailRealtime } from './ukRailRealtime.js';
import { createTransitousRailRealtime } from './transitousRailRealtime.js';
import { createTransitousRouting, TRANSITOUS_ROUTING_PREFIX } from './transitousRouting.js';
import { BEUROPE_PASS_PATH, createBEuropePassAvailability } from './bEuropePassAvailability.js';
import { railRealtimeProvider } from '../src/lib/ukRailRealtime.js';
import { createWebPushService } from './webPush.js';
import { prepareRailSave, applyRailSave } from '../src/lib/railSave.js';
import { favoriteRouteKey } from '../src/lib/railJourney.js';
import { normalizeRailRefreshProfile } from '../src/lib/railRefreshProfile.js';

const ENTITY_STORE_NAMES = ['Trip', 'TripSettings', 'TripGroup', 'TripShare', 'TripShareSubscription', 'RailFavoriteRoute', 'RailJourney'];
const STORE_NAMES = ['User', 'Session', ...ENTITY_STORE_NAMES, 'RailSaveOperation'];
const SESSION_COOKIE = 'trip_record_session';
const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 30;
const DEFAULT_RAIL_ROUTING_URL = 'https://brouter.de/brouter';
const RAIL_ROUTING_PROXY_PATH = '/api/trip-record/routing/rail/brouter';

function sendJson(res, status, data) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(data));
}

function sendEmpty(res, status = 204) {
  res.statusCode = status;
  res.end();
}

function readBody(req, limit = Infinity) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', chunk => {
      size += chunk.length;
      if (size > limit) {
        reject(Object.assign(new Error('Request body too large'), { statusCode: 413 }));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

async function readJsonBody(req, limit) {
  const body = (await readBody(req, limit)).toString('utf8');
  return body ? JSON.parse(body) : {};
}

function normalizeStore(data) {
  const normalized = { ...data };
  STORE_NAMES.forEach((storeName) => {
    if (!Array.isArray(normalized[storeName])) normalized[storeName] = [];
  });
  return normalized;
}

function safeSegment(value, fallback = 'file') {
  const cleaned = String(value || fallback).replace(/[^a-zA-Z0-9._-]/g, '_');
  return cleaned || fallback;
}

function getMimeType(fileName) {
  const ext = path.extname(fileName).toLowerCase();
  if (ext === '.pdf') return 'application/pdf';
  if (ext === '.kml') return 'application/vnd.google-earth.kml+xml';
  if (ext === '.geojson' || ext === '.json') return 'application/geo+json';
  if (ext === '.xml') return 'application/xml';
  return 'application/octet-stream';
}

function isSupportedUploadFile(fileName) {
  return ['.pdf', '.kml', '.geojson', '.json'].includes(path.extname(fileName).toLowerCase());
}

function parseCookies(req) {
  const header = req.headers.cookie || '';
  return Object.fromEntries(
    header
      .split(';')
      .map((part) => part.trim())
      .filter(Boolean)
      .map((part) => {
        const [name, ...rest] = part.split('=');
        return [name, decodeURIComponent(rest.join('='))];
      })
  );
}

function setSessionCookie(res, sessionId, req) {
  const secure = req.socket?.encrypted || req.headers['x-forwarded-proto'] === 'https';
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE}=${encodeURIComponent(sessionId)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${SESSION_MAX_AGE_SECONDS}${secure ? '; Secure' : ''}`
  );
}

function clearSessionCookie(res) {
  res.setHeader('Set-Cookie', `${SESSION_COOKIE}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`);
}

function publicUser(user) {
  if (!user) return null;
  return {
    id: user.id,
    email: user.email,
    full_name: user.full_name,
    role: user.role || 'user',
    created_date: user.created_date,
    updated_date: user.updated_date,
  };
}

function publicRecord(record) {
  if (!record) return record;
  const { user_id, created_by, ...safeRecord } = record;
  return safeRecord;
}

function rewriteSharedFileUrls(record, token) {
  const rewritten = { ...record };
  ['booking_pdf_url', 'kml_url'].forEach((key) => {
    const value = rewritten[key];
    if (typeof value === 'string' && value.startsWith('/api/trip-record/files/')) {
      rewritten[key] = value.replace('/api/trip-record/files/', `/api/trip-record/public-shares/${encodeURIComponent(token)}/files/`);
    }
  });
  return rewritten;
}

function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase();
}

function buildRailRoutingUpstreamUrl(requestUrl) {
  if (requestUrl.pathname !== RAIL_ROUTING_PROXY_PATH) return null;
  const coordinateText = requestUrl.searchParams.get('lonlats');
  if (!coordinateText) return null;
  const points = coordinateText.split('|');
  if (points.length < 2 || points.length > 50) return null;
  const validCoordinates = points.every((point) => {
    if (!/^-?\d+(?:\.\d+)?,-?\d+(?:\.\d+)?$/.test(point)) return false;
    const [lng, lat] = point.split(',').map(Number);
    return Number.isFinite(lng) && Number.isFinite(lat)
      && lng >= -180 && lng <= 180 && lat >= -90 && lat <= 90;
  });
  if (!validCoordinates) return null;

  const params = new URLSearchParams({
    lonlats: coordinateText,
    profile: 'rail',
    alternativeidx: '0',
    format: 'geojson',
  });
  return `${DEFAULT_RAIL_ROUTING_URL}?${params}`;
}

function parseFirstJsonObject(text) {
  let depth = 0;
  let inString = false;
  let isEscaped = false;
  let started = false;

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];

    if (!started) {
      if (/\s/.test(char)) continue;
      if (char !== '{') return null;
      started = true;
      depth = 1;
      continue;
    }

    if (isEscaped) {
      isEscaped = false;
      continue;
    }

    if (char === '\\' && inString) {
      isEscaped = true;
      continue;
    }

    if (char === '"') {
      inString = !inString;
      continue;
    }

    if (inString) continue;

    if (char === '{') depth += 1;
    if (char === '}') depth -= 1;

    if (depth === 0) {
      return JSON.parse(text.slice(0, index + 1));
    }
  }

  return null;
}

function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  return new Promise((resolve, reject) => {
    crypto.pbkdf2(String(password), salt, 120000, 32, 'sha256', (error, derivedKey) => {
      if (error) {
        reject(error);
        return;
      }
      resolve({ salt, password_hash: derivedKey.toString('hex') });
    });
  });
}

async function verifyPassword(password, user) {
  const { password_hash } = await hashPassword(password, user.password_salt);
  return crypto.timingSafeEqual(Buffer.from(password_hash, 'hex'), Buffer.from(user.password_hash, 'hex'));
}

export function tripRecordStoragePlugin({
  rttRefreshToken = process.env.RTT_REFRESH_TOKEN, rttWithoutLocalAuth = false, rttFetch,
  transitousApiUrl = process.env.TRANSITOUS_API_URL, transitousContact = process.env.TRANSITOUS_CONTACT, transitousFetch,
  pushSubject, pushSendNotification, bEuropeFetch,
} = {}) {
  const dataDir = process.env.TRIP_RECORD_DATA_DIR
    ? path.resolve(process.env.TRIP_RECORD_DATA_DIR)
    : path.resolve(process.cwd(), '.server-data');
  const dataFile = path.join(dataDir, 'trip-record.json');
  const uploadDir = path.join(dataDir, 'uploads');
  const ukRailRealtime = createUkRailRealtime({ refreshToken: rttRefreshToken, dataDir, fetchImpl: rttFetch });
  const transitousRailRealtime = createTransitousRailRealtime({
    dataDir, apiUrl: transitousApiUrl, contact: transitousContact || pushSubject, fetchImpl: transitousFetch,
  });
  const transitousRouting = createTransitousRouting({
    apiUrl: transitousApiUrl, contact: transitousContact || pushSubject, fetchImpl: transitousFetch,
  });
  const bEuropePass = createBEuropePassAvailability({ fetchImpl: bEuropeFetch });
  // Domestic GB trains go to RTT, other European trains to Transitous.
  async function railLookup(trips, profile) {
    const transitousTrips = trips.filter(trip => railRealtimeProvider(trip) === 'transitous');
    const [rtt, transitous] = await Promise.all([
      ukRailRealtime.lookup(trips.filter(trip => railRealtimeProvider(trip) !== 'transitous'), profile),
      transitousTrips.length ? transitousRailRealtime.lookup(transitousTrips, profile) : {},
    ]);
    return Object.fromEntries(trips.map(trip => [trip.id, transitous[trip.id] ?? rtt[trip.id] ?? null]));
  }
  const notifications = createWebPushService({
    dataDir, readData, subject: pushSubject, sendNotification: pushSendNotification, railLookup,
  });
  let writeQueue = Promise.resolve();
  let mutationQueue = Promise.resolve();

  async function ensureStorage() {
    await fs.mkdir(uploadDir, { recursive: true });
  }

  async function readData() {
    await ensureStorage();
    try {
      const text = await fs.readFile(dataFile, 'utf8');
      return normalizeStore(JSON.parse(text));
    } catch (error) {
      if (error instanceof SyntaxError) {
        const text = await fs.readFile(dataFile, 'utf8');
        const recovered = parseFirstJsonObject(text);
        if (!recovered) throw error;

        await fs.writeFile(`${dataFile}.corrupt-${Date.now()}`, text);
        await writeData(recovered);
        return normalizeStore(recovered);
      }
      if (error.code !== 'ENOENT') throw error;
      return normalizeStore({});
    }
  }

  async function writeData(data) {
    const previousWrite = writeQueue;
    let releaseWrite;
    writeQueue = new Promise((resolve) => {
      releaseWrite = resolve;
    });

    await previousWrite;
    try {
      await ensureStorage();
      const tmpFile = `${dataFile}.${crypto.randomUUID()}.tmp`;
      await fs.writeFile(tmpFile, JSON.stringify(normalizeStore(data), null, 2));
      await fs.rename(tmpFile, dataFile);
    } finally {
      releaseWrite();
    }
  }

  async function getCurrentUser(req, data) {
    const sessionId = parseCookies(req)[SESSION_COOKIE];
    if (!sessionId) return null;

    const now = new Date();
    const session = data.Session.find((item) => item.id === sessionId && new Date(item.expires_at) > now);
    if (!session) return null;

    return data.User.find((user) => user.id === session.user_id) || null;
  }

  async function requireUser(req, res, data) {
    const user = await getCurrentUser(req, data);
    if (!user) {
      sendJson(res, 401, { error: 'Authentication required' });
      return null;
    }
    return user;
  }

  async function createSession(data, user, res, req) {
    const now = new Date();
    const session = {
      id: crypto.randomUUID(),
      user_id: user.id,
      created_date: now.toISOString(),
      expires_at: new Date(now.getTime() + SESSION_MAX_AGE_SECONDS * 1000).toISOString(),
    };
    data.Session = data.Session.filter((item) => new Date(item.expires_at) > now);
    data.Session.push(session);
    setSessionCookie(res, session.id, req);
  }

  async function sendUploadedFile(req, res, userIdValue, fileNameValue, cacheControl = 'public, max-age=31536000, immutable') {
    const userId = safeSegment(userIdValue);
    const fileName = safeSegment(fileNameValue);
    const userUploadDir = path.resolve(uploadDir, userId);
    const filePath = path.resolve(userUploadDir, fileName);

    if (!filePath.startsWith(`${userUploadDir}${path.sep}`)) {
      sendJson(res, 400, { error: 'Invalid file path' });
      return;
    }

    try {
      const file = await fs.readFile(filePath);
      const mimeType = getMimeType(fileName);
      const range = req.headers.range;
      const rangeMatch = /^bytes=(\d*)-(\d*)$/.exec(range || '');

      res.setHeader('Content-Type', mimeType);
      res.setHeader('Cache-Control', cacheControl);
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('Content-Disposition', `inline; filename="${fileName.replace(/"/g, '_')}"`);

      if (rangeMatch) {
        const isSuffixRange = !rangeMatch[1] && rangeMatch[2];
        const suffixLength = isSuffixRange ? Number(rangeMatch[2]) : 0;
        const requestedStart = isSuffixRange ? file.length - suffixLength : Number(rangeMatch[1] || 0);
        const requestedEnd = isSuffixRange ? file.length - 1 : Number(rangeMatch[2] || file.length - 1);
        const start = Math.max(0, requestedStart);
        const end = Math.min(file.length - 1, requestedEnd);

        if (start > end || start >= file.length) {
          res.statusCode = 416;
          res.setHeader('Content-Range', `bytes */${file.length}`);
          res.end();
          return;
        }

        const chunk = file.subarray(start, end + 1);
        res.statusCode = 206;
        res.setHeader('Content-Range', `bytes ${start}-${end}/${file.length}`);
        res.setHeader('Content-Length', String(chunk.length));
        if (req.method === 'HEAD') {
          res.end();
          return;
        }
        res.end(chunk);
        return;
      }

      res.statusCode = 200;
      res.setHeader('Content-Length', String(file.length));
      if (req.method === 'HEAD') {
        res.end();
        return;
      }
      res.end(file);
    } catch (error) {
      if (error.code === 'ENOENT') {
        sendJson(res, 404, { error: 'File not found' });
        return;
      }
      throw error;
    }
  }

  async function handleAuth(req, res, action, data) {
    if (action === 'me' && req.method === 'GET') {
      const user = await getCurrentUser(req, data);
      if (!user) {
        sendJson(res, 401, { error: 'Authentication required' });
        return true;
      }
      sendJson(res, 200, publicUser(user));
      return true;
    }

    if (action === 'register' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const email = normalizeEmail(body.email);
      const password = String(body.password || '');
      const fullName = String(body.full_name || '').trim() || email;

      if (!email || !email.includes('@')) {
        sendJson(res, 400, { error: 'Valid email is required' });
        return true;
      }
      if (password.length < 6) {
        sendJson(res, 400, { error: 'Password must be at least 6 characters' });
        return true;
      }
      if (data.User.some((user) => user.email === email)) {
        sendJson(res, 409, { error: 'User already exists' });
        return true;
      }

      const now = new Date().toISOString();
      const { salt, password_hash } = await hashPassword(password);
      const user = {
        id: crypto.randomUUID(),
        email,
        full_name: fullName,
        role: data.User.length === 0 ? 'admin' : 'user',
        password_salt: salt,
        password_hash,
        created_date: now,
        updated_date: now,
      };
      data.User.push(user);
      await createSession(data, user, res, req);
      await writeData(data);
      sendJson(res, 201, publicUser(user));
      return true;
    }

    if (action === 'login' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const email = normalizeEmail(body.email);
      const user = data.User.find((item) => item.email === email);
      if (!user || !(await verifyPassword(body.password || '', user))) {
        sendJson(res, 401, { error: 'Invalid email or password' });
        return true;
      }

      await createSession(data, user, res, req);
      await writeData(data);
      sendJson(res, 200, publicUser(user));
      return true;
    }

    if (action === 'logout' && req.method === 'POST') {
      const sessionId = parseCookies(req)[SESSION_COOKIE];
      data.Session = data.Session.filter((session) => session.id !== sessionId);
      clearSessionCookie(res);
      await writeData(data);
      // Session revocation also stops the scheduler. Push-file failures must
      // never keep someone logged in when they request a logout.
      await notifications.removeSession(sessionId).catch(error => console.warn('Notification logout cleanup failed:', error.code || error.name));
      sendJson(res, 200, { ok: true });
      return true;
    }

    return false;
  }

  async function handleApi(req, res, next) {
    const requestUrl = new URL(req.url, 'http://localhost');
    if (!requestUrl.pathname.startsWith('/api/trip-record')) {
      next();
      return;
    }

    let releaseMutation;
    try {
      if (requestUrl.pathname.startsWith('/api/trip-record/routing/rail/')) {
        if (req.method !== 'GET') {
          sendJson(res, 405, { error: 'Method not allowed' });
          return;
        }
        const upstreamUrl = buildRailRoutingUpstreamUrl(requestUrl);
        if (!upstreamUrl) {
          sendJson(res, 400, { error: 'Invalid rail routing request' });
          return;
        }

        try {
          const upstream = await fetch(upstreamUrl, {
            headers: { Accept: 'application/json' },
            signal: AbortSignal.timeout(45000),
          });
          const body = await upstream.text();
          res.statusCode = upstream.status;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.setHeader('Cache-Control', 'no-store');
          res.end(body);
        } catch (error) {
          sendJson(res, 502, { error: error.message || 'Rail routing service unavailable' });
        }
        return;
      }

      const parts = requestUrl.pathname
        .replace(/^\/api\/trip-record\/?/, '')
        .split('/')
        .filter(Boolean)
        .map(decodeURIComponent);
      if (['POST', 'PATCH', 'DELETE'].includes(req.method)
        && (parts[0] === 'auth' || parts[0] === 'rail-journeys' || ENTITY_STORE_NAMES.includes(parts[0]))) {
        // Hold the lock across read, merge and write. Serializing file writes
        // alone lets concurrent autosaves replace each other's snapshots.
        const previousMutation = mutationQueue;
        mutationQueue = new Promise(resolve => { releaseMutation = resolve; });
        await previousMutation;
      }
      const data = await readData();

      if (parts[0] === 'health') {
        sendJson(res, 200, { ok: true, dataDir });
        return;
      }

      if (parts[0] === 'auth' && await handleAuth(req, res, parts[1], data)) {
        return;
      }

      if (parts[0] === 'files' && parts[1] && parts[2] && ['GET', 'HEAD'].includes(req.method)) {
        await sendUploadedFile(req, res, parts[1], parts[2]);
        return;
      }

      if (parts[0] === 'public-shares' && parts[1] && parts[2] === 'files' && parts[3] && parts[4] && ['GET', 'HEAD'].includes(req.method)) {
        const token = parts[1];
        const share = data.TripShare.find((item) => item.token === token && item.enabled !== false);
        if (!share) {
          sendJson(res, 404, { error: 'Share link not found' });
          return;
        }

        const userId = safeSegment(parts[3]);
        if (userId !== share.user_id) {
          sendJson(res, 403, { error: 'Forbidden' });
          return;
        }

        await sendUploadedFile(req, res, share.user_id, parts[4], 'public, max-age=3600');
        return;
      }

      if (parts[0] === 'public-shares' && parts[1] && req.method === 'GET') {
        const token = parts[1];
        const share = data.TripShare.find((item) => item.token === token && item.enabled !== false);
        if (!share) {
          sendJson(res, 404, { error: 'Share link not found' });
          return;
        }

        const owner = data.User.find((user) => user.id === share.user_id);
        const trips = data.Trip
          .filter((item) => item.user_id === share.user_id && item.trip_name === share.group_name && !item.trashed_at)
          .sort((a, b) => {
            const dc = String(a.date || '').localeCompare(String(b.date || ''));
            if (dc !== 0) return dc;
            return String(a.departure_time || '99:99').localeCompare(String(b.departure_time || '99:99'));
          });
        const group = share.include_details === false
          ? null
          : data.TripGroup.find((item) => item.user_id === share.user_id && item.name === share.group_name) || null;

        sendJson(res, 200, {
          share: {
            token: share.token,
            group_name: share.group_name,
            enabled: share.enabled !== false,
            include_details: share.include_details !== false,
            created_date: share.created_date,
            updated_date: share.updated_date,
            owner_name: owner?.full_name || owner?.email || share.created_by || '',
          },
          trips: trips.map((trip) => rewriteSharedFileUrls(publicRecord(trip), token)),
          group: publicRecord(group),
        });
        return;
      }

      // `uk-rail` is the original path, kept for clients loaded before `rail`.
      if (parts[0] === 'realtime' && ['rail', 'uk-rail'].includes(parts[1])) {
        if (!rttWithoutLocalAuth && !await requireUser(req, res, data)) return;
        if (req.method !== 'POST') {
          sendJson(res, 405, { error: 'Method not allowed' });
          return;
        }
        const body = await readJsonBody(req);
        if (!Array.isArray(body.trips) || body.trips.length > 100
          || body.trips.some(trip => !trip || typeof trip.id !== 'string' || trip.id.length > 250)) {
          sendJson(res, 400, { error: 'Invalid train lookup request' });
          return;
        }
        res.setHeader('Cache-Control', 'no-store');
        sendJson(res, 200, await railLookup(body.trips, normalizeRailRefreshProfile(body.refresh_profile)));
        // Fresh live data may change a train another device is waiting for.
        if (!rttWithoutLocalAuth) notifications.tick().catch(error => console.warn('Train update check failed:', error.code || error.name));
        return;
      }

      // Eurostar pass-holder availability relay (B-Europe has no CORS).
      if (requestUrl.pathname === BEUROPE_PASS_PATH) {
        if (!rttWithoutLocalAuth && !await requireUser(req, res, data)) return;
        if (req.method !== 'GET') {
          sendJson(res, 405, { error: 'Method not allowed' });
          return;
        }
        const result = await bEuropePass.handle(requestUrl);
        res.setHeader('Cache-Control', 'no-store');
        if (result.retryAfter) res.setHeader('Retry-After', String(result.retryAfter));
        sendJson(res, result.status, result.body);
        return;
      }

      // Route planning relay: the planner falls back to the public API when
      // this answers 401/404, e.g. in Supabase mode without a server session.
      if (requestUrl.pathname.startsWith(TRANSITOUS_ROUTING_PREFIX)) {
        if (!rttWithoutLocalAuth && !await requireUser(req, res, data)) return;
        if (req.method !== 'GET') {
          sendJson(res, 405, { error: 'Method not allowed' });
          return;
        }
        const result = await transitousRouting.handle(requestUrl);
        res.setHeader('Cache-Control', 'no-store');
        if (result.retryAfter) res.setHeader('Retry-After', String(result.retryAfter));
        if (result.body) {
          sendJson(res, result.status, result.body);
        } else {
          res.statusCode = result.status;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(result.text);
        }
        return;
      }

      const user = await requireUser(req, res, data);
      if (!user) return;

      if (parts[0] === 'notifications') {
        res.setHeader('Cache-Control', 'no-store');
        if (rttWithoutLocalAuth) {
          sendJson(res, 200, { supported: false, reason: 'Notifications require built-in server storage' });
          return;
        }
        if (req.method === 'GET' && parts[1] === 'config') {
          sendJson(res, 200, await notifications.config());
          return;
        }
        if (req.method !== 'POST') {
          sendJson(res, 405, { error: 'Method not allowed' });
          return;
        }
        let validOrigin = !req.headers.origin;
        try { if (req.headers.origin) validOrigin = new URL(req.headers.origin).host === req.headers.host; }
        catch { validOrigin = false; }
        if (req.headers['sec-fetch-site'] === 'cross-site' || !validOrigin) {
          sendJson(res, 403, { error: 'Cross-origin notification requests are not allowed' });
          return;
        }
        let body;
        try { body = await readJsonBody(req, 16384); }
        catch (error) { sendJson(res, error.statusCode || 400, { error: 'Invalid notification request' }); return; }
        if (!body || typeof body !== 'object') {
          sendJson(res, 400, { error: 'Invalid notification request' });
          return;
        }
        const sessionId = parseCookies(req)[SESSION_COOKIE];
        if (parts[1] === 'subscribe') {
          sendJson(res, 200, await notifications.subscribe(user.id, sessionId, body));
          return;
        }
        if (typeof body.endpoint !== 'string' || body.endpoint.length > 4096) {
          sendJson(res, 400, { error: 'Invalid notification endpoint' });
          return;
        }
        if (parts[1] === 'status') sendJson(res, 200, await notifications.status(user.id, sessionId, body.endpoint));
        else if (parts[1] === 'unsubscribe') sendJson(res, 200, await notifications.unsubscribe(user.id, sessionId, body.endpoint));
        else if (parts[1] === 'test') sendJson(res, 200, await notifications.test(user.id, sessionId, body.endpoint));
        else sendJson(res, 404, { error: 'Unknown notification operation' });
        return;
      }

      if (parts[0] === 'uploads' && req.method === 'POST') {
        const body = await readBody(req);
        const originalName = safeSegment(requestUrl.searchParams.get('fileName'));
        if (!isSupportedUploadFile(originalName)) {
          sendJson(res, 400, { error: 'Only PDF, KML, and GeoJSON uploads are supported' });
          return;
        }
        const fileName = `${crypto.randomUUID()}-${originalName}`;
        const userUploadDir = path.join(uploadDir, user.id);
        await fs.mkdir(userUploadDir, { recursive: true });
        await fs.writeFile(path.join(userUploadDir, fileName), body);
        sendJson(res, 201, {
          file_url: `/api/trip-record/files/${encodeURIComponent(user.id)}/${encodeURIComponent(fileName)}`,
          file_name: originalName,
          stored_file_name: fileName,
          stored_file_path: `uploads/${user.id}/${fileName}`,
          file_type: req.headers['content-type'] || 'application/octet-stream',
        });
        return;
      }

      if (parts[0] === 'rail-journeys' && req.method === 'POST') {
        const body = await readJsonBody(req, 2 * 1024 * 1024);
        const prepared = prepareRailSave(data, body, user);
        if (!prepared.replay) await writeData(applyRailSave(data, prepared));
        sendJson(res, 200, prepared.result);
        return;
      }

      const storeName = parts[0];
      if (!ENTITY_STORE_NAMES.includes(storeName)) {
        sendJson(res, 404, { error: 'Unknown store' });
        return;
      }

      const id = parts[1];
      const records = data[storeName];
      const userRecords = records.filter((item) => item.user_id === user.id);

      if (req.method === 'GET' && !id) {
        sendJson(res, 200, userRecords);
        return;
      }

      if (req.method === 'GET' && id) {
        const record = records.find((item) => item.id === id && item.user_id === user.id);
        if (!record) {
          sendJson(res, 404, { error: 'Record not found' });
          return;
        }
        sendJson(res, 200, record);
        return;
      }

      if (req.method === 'POST' && !id) {
        const now = new Date().toISOString();
        const body = await readJsonBody(req);
        if (storeName === 'RailFavoriteRoute') {
          const routeKey = favoriteRouteKey(body);
          const duplicate = userRecords.find(item => favoriteRouteKey(item) === routeKey);
          if (duplicate) { sendJson(res, 200, duplicate); return; }
        }
        const record = {
          ...body,
          id: body.id || crypto.randomUUID(),
          user_id: user.id,
          created_date: body.created_date || now,
          updated_date: now,
          created_by: user.email,
        };
        records.push(record);
        await writeData(data);
        sendJson(res, 201, record);
        return;
      }

      if (req.method === 'PATCH' && id) {
        const index = records.findIndex((item) => item.id === id && item.user_id === user.id);
        if (index === -1) {
          sendJson(res, 404, { error: 'Record not found' });
          return;
        }
        const body = await readJsonBody(req);
        const existing = records[index];
        const record = {
          ...existing,
          ...body,
          id,
          user_id: user.id,
          created_date: existing.created_date,
          created_by: existing.created_by || user.email,
          updated_date: new Date().toISOString(),
        };
        records[index] = record;
        await writeData(data);
        sendJson(res, 200, record);
        return;
      }

      if (req.method === 'DELETE' && id) {
        data[storeName] = records.filter((item) => !(item.id === id && item.user_id === user.id));
        await writeData(data);
        sendEmpty(res);
        return;
      }

      sendJson(res, 405, { error: 'Method not allowed' });
    } catch (error) {
      sendJson(res, error.statusCode || 500, { error: error.message || 'Server storage error' });
    } finally {
      releaseMutation?.();
    }
  }

  function startReminders(server) {
    if (rttWithoutLocalAuth || !server.httpServer) return;
    const check = () => notifications.tick().catch(error => console.warn('Trip reminder check failed:', error.code || error.name));
    const timer = setInterval(check, 30000);
    timer.unref();
    server.httpServer.once('listening', check);
    server.httpServer.once('close', () => clearInterval(timer));
  }

  return {
    name: 'trip-record-server-storage',
    configureServer(server) {
      server.middlewares.use(handleApi);
      startReminders(server);
    },
    configurePreviewServer(server) {
      server.middlewares.use(handleApi);
      startReminders(server);
    },
  };
}
