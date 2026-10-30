import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import webPush from 'web-push';
import { getDueTripReminder, REMINDER_MINUTES } from '../src/lib/tripReminders.js';
import { isRailEnquiryInWindow, isRealtimeRailTrip, railTripKey } from '../src/lib/ukRailRealtime.js';
import { railPlannedSnapshot, railUpdateChanges, railUpdateNotification, railUpdateSnapshot } from '../src/lib/railUpdateNotifications.js';

const RAIL_SEEN_RETENTION_MS = 3 * 86400000;

function latestSettings(data, userId) {
  return (data.TripSettings || []).filter(item => item.user_id === userId)
    .sort((a, b) => String(b.created_date || '').localeCompare(String(a.created_date || '')))[0] || null;
}

// Mirrors the client's transport-type check without importing browser helpers.
function isNationalRailType(trip, settings) {
  const types = Array.isArray(settings?.transport_types) ? settings.transport_types : [];
  const main = types.find(item => item.id === trip.main_category_id)
    || types.find(item => (item.subtypes || []).some(subtype => subtype.id === trip.category_id || subtype.name === trip.category));
  return ['train', 'train-fast'].includes(main?.icon);
}

function badRequest(message, statusCode = 400) {
  return Object.assign(new Error(message), { statusCode });
}

export function validatePushSubscription(value) {
  try {
    const url = new URL(value.endpoint);
    // Never let an authenticated client turn the sender into an arbitrary
    // HTTP proxy. Only the browser vendors' public push endpoints are allowed.
    const allowed = ['push.apple.com', 'push.services.mozilla.com', 'notify.windows.com']
      .some(domain => url.hostname === domain || url.hostname.endsWith(`.${domain}`))
      || url.hostname === 'fcm.googleapis.com';
    if (!allowed || url.protocol !== 'https:' || url.username || url.password || url.port || url.hash || value.endpoint.length > 4096) throw new Error();
    const { p256dh, auth } = value.keys;
    if (!/^[\w-]+={0,2}$/.test(p256dh) || !/^[\w-]+={0,2}$/.test(auth)) throw new Error();
    const publicKey = Buffer.from(p256dh, 'base64url');
    if (publicKey.length !== 65 || publicKey[0] !== 4 || Buffer.from(auth, 'base64url').length !== 16) throw new Error();
    crypto.ECDH.convertKey(publicKey, 'prime256v1');
    return { endpoint: url.href, keys: { p256dh, auth } };
  } catch {
    throw badRequest('Invalid push subscription');
  }
}

export function createWebPushService({ dataDir, readData, subject, sendNotification = webPush.sendNotification, now = Date.now, railLookup = null }) {
  const stateFile = path.join(dataDir, 'web-push.json');
  const keysFile = path.join(dataDir, 'web-push-vapid.json');
  let queue = Promise.resolve();
  let keysPromise;
  let ticking = false;

  const serial = operation => {
    const pending = queue.then(operation);
    queue = pending.catch(() => {});
    return pending;
  };
  async function keys() {
    if (!keysPromise) {
      keysPromise = (async () => {
        await fs.mkdir(dataDir, { recursive: true });
        try {
          await fs.writeFile(keysFile, JSON.stringify(webPush.generateVAPIDKeys()), { flag: 'wx', mode: 0o600 });
        } catch (error) {
          if (error.code !== 'EEXIST') throw error;
        }
        return JSON.parse(await fs.readFile(keysFile, 'utf8'));
      })().catch(error => { keysPromise = null; throw error; });
    }
    return keysPromise;
  }
  async function readState() {
    try { return JSON.parse(await fs.readFile(stateFile, 'utf8')); }
    catch (error) { if (error.code === 'ENOENT') return { devices: [] }; throw error; }
  }
  async function save(state) {
    await fs.mkdir(dataDir, { recursive: true });
    const temporary = `${stateFile}.${crypto.randomUUID()}.tmp`;
    await fs.writeFile(temporary, JSON.stringify(state), { mode: 0o600 });
    await fs.rename(temporary, stateFile);
  }
  async function send(device, payload, ttl = 300) {
    const pair = await keys();
    return sendNotification(device.subscription, JSON.stringify(payload), {
      vapidDetails: { ...pair, subject: subject || 'mailto:admin@trip-record.invalid' },
      TTL: ttl, urgency: 'high', timeout: 10000,
    });
  }
  // Refreshes owners' UK and European trains (through the shared RTT/Transitous
  // caches and their quotas) so changes reach subscribed devices even when no
  // app window is open.
  async function collectRailUpdates() {
    const updates = new Map();
    if (!railLookup) return updates;
    const users = new Set((await readState()).devices.filter(device => device.rail_updates !== false).map(device => device.user_id));
    if (!users.size) return updates;
    const data = await readData();
    const timestamp = now();
    for (const userId of users) {
      const settings = latestSettings(data, userId);
      const trips = (data.Trip || []).filter(trip => trip.user_id === userId && !trip.trashed_at)
        .map(trip => ({ ...trip, _nationalRail: isNationalRailType(trip, settings) }))
        .filter(trip => isRealtimeRailTrip(trip) && isRailEnquiryInWindow(trip, null, timestamp))
        .slice(0, 100);
      if (!trips.length) continue;
      try {
        updates.set(userId, { trips, results: await railLookup(trips, settings?.rtt_refresh_profile || null), language: settings?.language });
      } catch (error) {
        console.warn('Train update lookup failed:', error.code || error.name);
      }
    }
    return updates;
  }
  const owns = (device, userId, sessionId, endpoint) => device.user_id === userId && device.session_id === sessionId && device.subscription.endpoint === endpoint;

  return {
    async config() { return { supported: true, publicKey: (await keys()).publicKey }; },
    status(userId, sessionId, endpoint) {
      return serial(async () => {
        const device = (await readState()).devices.find(item => owns(item, userId, sessionId, endpoint));
        return { enabled: Boolean(device), reminder_minutes: device?.reminder_minutes ?? 30, rail_updates: device?.rail_updates !== false };
      });
    },
    subscribe(userId, sessionId, body) {
      const subscription = validatePushSubscription(body.subscription);
      if (!REMINDER_MINUTES.includes(body.reminder_minutes)) throw badRequest('Invalid reminder interval');
      try { new Intl.DateTimeFormat('en', { timeZone: body.time_zone }).format(); }
      catch { throw badRequest('Invalid time zone'); }
      if (typeof body.time_zone !== 'string' || body.time_zone.length > 100) throw badRequest('Invalid time zone');
      if (body.rail_updates !== undefined && typeof body.rail_updates !== 'boolean') throw badRequest('Invalid train update preference');
      return serial(async () => {
        const state = await readState();
        const previous = state.devices.find(item => owns(item, userId, sessionId, subscription.endpoint));
        if (state.devices.filter(item => item.user_id === userId).length >= 20 && !previous) throw badRequest('Too many notification devices', 429);
        // The same browser subscription must never deliver multiple accounts'
        // private itineraries after switching accounts on a shared phone.
        state.devices = state.devices.filter(item => item.subscription.endpoint !== subscription.endpoint);
        state.devices.push({
          subscription, user_id: userId, session_id: sessionId,
          reminder_minutes: body.reminder_minutes, time_zone: body.time_zone,
          rail_updates: body.rail_updates ?? previous?.rail_updates ?? true,
          sent: previous?.sent || {}, rail_seen: previous?.rail_seen || {}, last_test: previous?.last_test || 0,
        });
        await save(state);
        return { enabled: true, reminder_minutes: body.reminder_minutes, rail_updates: state.devices.at(-1).rail_updates };
      });
    },
    unsubscribe(userId, sessionId, endpoint) {
      return serial(async () => {
        const state = await readState();
        state.devices = state.devices.filter(item => !owns(item, userId, sessionId, endpoint));
        await save(state);
        return { enabled: false };
      });
    },
    removeSession(sessionId) {
      return serial(async () => {
        const state = await readState();
        const devices = state.devices.filter(item => item.session_id !== sessionId);
        if (devices.length !== state.devices.length) await save({ ...state, devices });
      });
    },
    test(userId, sessionId, endpoint) {
      return serial(async () => {
        const state = await readState();
        const device = state.devices.find(item => owns(item, userId, sessionId, endpoint));
        if (!device) throw badRequest('Notifications are not enabled on this device', 404);
        if (now() - device.last_test < 60000) throw badRequest('Wait one minute before testing again', 429);
        device.last_test = now();
        await save(state);
        try {
          await send(device, { title: 'Trip Record 通知測試', body: '通知已啟用，出發提醒會傳送至這部裝置。', tag: 'trip-record-test', url: '/settings' });
        } catch (error) {
          if ([404, 410].includes(error.statusCode)) {
            state.devices = state.devices.filter(item => item !== device);
            await save(state);
            throw badRequest('Subscription expired; enable notifications again', 410);
          }
          throw badRequest('Push service unavailable; please try again later', 502);
        }
        return { ok: true };
      });
    },
    async tick() {
      if (ticking) return;
      ticking = true;
      try {
        // RTT lookups can take seconds; run them before taking the state queue.
        const railUpdates = await collectRailUpdates();
        await serial(async () => {
          const state = await readState();
          if (!state.devices.length) return;
          const data = await readData();
          const timestamp = now();
          const sessions = new Map(data.Session.filter(session => Date.parse(session.expires_at) > timestamp).map(session => [session.id, session.user_id]));
          state.devices = state.devices.filter(device => sessions.get(device.session_id) === device.user_id);
          const deliver = async (device, payload, ttl) => {
            try {
              await send(device, payload, ttl);
              return true;
            } catch (error) {
              if ([404, 410].includes(error.statusCode)) state.devices = state.devices.filter(item => item !== device);
              else console.warn('Trip notification push failed:', error.statusCode || error.code || 'network error');
              return false;
            }
          };
          for (const device of [...state.devices]) {
            device.sent = Object.fromEntries(Object.entries(device.sent || {}).filter(([, at]) => timestamp - at < 30 * 86400000));
            for (const trip of data.Trip.filter(trip => trip.user_id === device.user_id)) {
              const reminder = getDueTripReminder(trip, device, timestamp);
              if (!reminder || device.sent[reminder.key]) continue;
              if (await deliver(device, reminder.payload, Math.max(1, Math.min(300, Math.floor((reminder.departure - timestamp) / 1000))))) {
                device.sent[reminder.key] = timestamp;
                // Persist after every delivery so later failures/restarts do
                // not repeat reminders already accepted by the push provider.
                await save(state);
              } else if (!state.devices.includes(device)) break;
            }
            if (!state.devices.includes(device) || device.rail_updates === false) continue;
            device.rail_seen = Object.fromEntries(Object.entries(device.rail_seen || {}).filter(([, seen]) => timestamp - seen.at < RAIL_SEEN_RETENTION_MS));
            const rail = railUpdates.get(device.user_id);
            for (const trip of rail?.trips || []) {
              const result = rail.results[trip.id];
              const snapshot = railUpdateSnapshot(result);
              if (!snapshot) continue;
              const key = railTripKey(trip);
              const changes = railUpdateChanges(device.rail_seen[key]?.snapshot || railPlannedSnapshot(result), snapshot);
              if (changes.length && !await deliver(device, railUpdateNotification(trip, result, changes, rail.language), 900)) {
                if (!state.devices.includes(device)) break;
                continue; // Retry a transient failure on the next check.
              }
              device.rail_seen[key] = { snapshot, at: timestamp };
              if (changes.length) await save(state);
            }
          }
          await save(state);
        });
      } finally { ticking = false; }
    },
  };
}
