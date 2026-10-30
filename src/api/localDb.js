import { filterActiveTrips } from '../lib/trashTrips';
import { favoriteRouteKey } from '../lib/railMetadata.js';
import { createDeviceCache } from '../lib/deviceCache.js';
import { withReadTimeout } from '../lib/networkRead.js';
import { t } from '../lib/i18n.js';

const DB_NAME = 'trip-record-local';
const DB_VERSION = 3;
const STORE_NAMES = ['Trip', 'TripSettings', 'TripGroup', 'TripShare', 'TripShareSubscription', 'RailFavoriteRoute', 'RailJourney'];
const REMOTE_TABLE = import.meta.env.VITE_SUPABASE_TABLE || 'trip_record_records';
const REMOTE_OWNER_ID = import.meta.env.VITE_SUPABASE_OWNER_ID || 'default';
const REMOTE_FILE_BUCKET = import.meta.env.VITE_SUPABASE_FILE_BUCKET || '';
const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL?.replace(/\/$/, '');
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY;
const SERVER_API_URL = (import.meta.env.VITE_TRIP_RECORD_API_URL || '/api/trip-record').replace(/\/$/, '');
const hasSupabaseConfig = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);
const shouldUseServerStorage = import.meta.env.VITE_DISABLE_SERVER_STORAGE !== 'true';
const shouldMigrateIndexedDbToServer = import.meta.env.VITE_MIGRATE_INDEXEDDB_TO_SERVER === 'true';
const REMOTE_PAGE_SIZE = 1000;
const deviceCache = createDeviceCache(JSON.stringify(hasSupabaseConfig
  ? ['supabase', SUPABASE_URL, REMOTE_TABLE, REMOTE_OWNER_ID]
  : [shouldUseServerStorage ? 'server' : 'local', SERVER_API_URL]));
let activeServerUser = null;
let serverSessionVerified = false;
let serverAuthRevision = 0;

const localUser = {
  id: 'local-user',
  email: 'local@trip-record',
  full_name: 'Local User',
  role: 'admin',
};

let dbPromise;

function openDatabase() {
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(new Error('IndexedDB is not available in this environment.'));
  }

  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = () => {
        const database = request.result;
        [...STORE_NAMES, 'RailSaveOperation'].forEach((storeName) => {
          if (!database.objectStoreNames.contains(storeName)) {
            database.createObjectStore(storeName, { keyPath: 'id' });
          }
        });
      };

      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  return dbPromise;
}

async function withStore(storeName, mode, callback) {
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(storeName, mode);
    const store = transaction.objectStore(storeName);
    const result = callback(store);

    transaction.oncomplete = () => resolve(result);
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
}

function getRequestResult(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function normalizeLimit(limit) {
  const parsed = Number(limit);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

function sortRecords(records, sortBy) {
  if (!sortBy) return records;

  const descending = sortBy.startsWith('-');
  const key = descending ? sortBy.slice(1) : sortBy;

  return [...records].sort((a, b) => {
    const av = a?.[key] ?? '';
    const bv = b?.[key] ?? '';
    const result = String(av).localeCompare(String(bv), undefined, { numeric: true });
    return descending ? -result : result;
  });
}

function makeLocalEntity(storeName) {
  return {
    async list(sortBy, limit) {
      const records = await withStore(storeName, 'readonly', (store) => getRequestResult(store.getAll()));
      return sortRecords(records, sortBy).slice(0, normalizeLimit(limit));
    },

    async filter(criteria = {}, sortBy, limit) {
      const records = await this.list(sortBy);
      const filtered = records.filter((record) =>
        Object.entries(criteria).every(([key, value]) => record?.[key] === value)
      );
      return filtered.slice(0, normalizeLimit(limit));
    },

    async get(id) {
      if (!id) return null;
      return withStore(storeName, 'readonly', (store) => getRequestResult(store.get(id)));
    },

    async create(data) {
      const now = new Date().toISOString();
      const record = {
        ...data,
        id: crypto.randomUUID(),
        created_date: now,
        updated_date: now,
        created_by: localUser.email,
      };

      await withStore(storeName, 'readwrite', (store) => store.put(record));
      return record;
    },

    async update(id, data) {
      const existing = await this.get(id);
      if (!existing) throw new Error(`${storeName} record not found: ${id}`);

      const record = {
        ...existing,
        ...data,
        id,
        updated_date: new Date().toISOString(),
        created_date: existing.created_date,
        created_by: existing.created_by || localUser.email,
      };

      await withStore(storeName, 'readwrite', (store) => store.put(record));
      return record;
    },

    async delete(id) {
      await withStore(storeName, 'readwrite', (store) => store.delete(id));
      return { id };
    },
  };
}

let serverMigrationPromise;
let railBackend = null;

function isMissingServer(error) {
  return error?.canFallbackToLocal === true;
}

async function withLocalFallback(operation, fallback) {
  try {
    return await operation();
  } catch (error) {
    if (isMissingServer(error) && !activeServerUser) { railBackend = 'local'; return fallback(); }
    throw error;
  }
}

async function serverRequest(path, options = {}) {
  if (activeServerUser && !serverSessionVerified && options.method && options.method !== 'GET' && !path.startsWith('/auth/')) {
    throw new Error(t("正在驗證帳戶，暫時只能瀏覽已儲存的資料。"));
  }
  let response;
  try {
    response = await fetch(`${SERVER_API_URL}${path}`, {
      ...options,
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        ...options.headers,
      },
    });
  } catch (error) {
    error.canFallbackToLocal = true;
    throw error;
  }
  const contentType = response.headers.get('content-type') || '';
  const isJson = contentType.includes('application/json');

  if (response.status === 404 && options.allowMissing) return null;
  if (response.status === 404 && !isJson) {
    const error = new Error('Server storage API is not available.');
    error.canFallbackToLocal = true;
    throw error;
  }

  if (!response.ok) {
    const message = isJson ? await response.json() : await response.text();
    const error = new Error(
      typeof message === 'string'
        ? `Server storage request failed (${response.status}): ${message}`
        : message.error || `Server storage request failed (${response.status})`
    );
    error.status = response.status;
    throw error;
  }

  if (response.status === 204) return null;
  if (!isJson) {
    const error = new Error('Server storage API returned a non-JSON response.');
    error.canFallbackToLocal = true;
    throw error;
  }
  return response.json();
}

async function migrateLocalDataToServer() {
  for (const storeName of STORE_NAMES) {
    const localRecords = await makeLocalEntity(storeName).list();
    if (localRecords.length === 0) continue;

    const serverRecords = await serverRequest(`/${encodeURIComponent(storeName)}`);
    const serverIds = new Set(serverRecords.map((record) => record.id));
    const missingRecords = localRecords.filter((record) => record.id && !serverIds.has(record.id));

    for (const record of missingRecords) {
      await serverRequest(`/${encodeURIComponent(storeName)}`, {
        method: 'POST',
        body: JSON.stringify(record),
      });
    }
  }
}

async function ensureLocalDataMigrated() {
  if (!shouldUseServerStorage || hasSupabaseConfig || !shouldMigrateIndexedDbToServer) return;

  if (!serverMigrationPromise) {
    serverMigrationPromise = migrateLocalDataToServer().catch((error) => {
      if (isMissingServer(error)) return;
      throw error;
    });
  }

  return serverMigrationPromise;
}

function makeServerEntity(storeName) {
  const localEntity = makeLocalEntity(storeName);
  const storePath = `/${encodeURIComponent(storeName)}`;

  return {
    async list(sortBy, limit) {
      return withLocalFallback(
        async () => {
          await ensureLocalDataMigrated();
          const records = await serverRequest(storePath);
          railBackend = 'server';
          return sortRecords(records, sortBy).slice(0, normalizeLimit(limit));
        },
        () => localEntity.list(sortBy, limit)
      );
    },

    async filter(criteria = {}, sortBy, limit) {
      const records = await this.list(sortBy);
      const filtered = records.filter((record) =>
        Object.entries(criteria).every(([key, value]) => record?.[key] === value)
      );
      return filtered.slice(0, normalizeLimit(limit));
    },

    async get(id) {
      if (!id) return null;
      return withLocalFallback(
        async () => {
          await ensureLocalDataMigrated();
          const record = await serverRequest(`${storePath}/${encodeURIComponent(id)}`, { allowMissing: true });
          railBackend = 'server';
          return record;
        },
        () => localEntity.get(id)
      );
    },

    async create(data) {
      return withLocalFallback(
        async () => serverRequest(storePath, {
          method: 'POST',
          body: JSON.stringify(data),
        }),
        () => localEntity.create(data)
      );
    },

    async update(id, data) {
      return withLocalFallback(
        async () => {
          await ensureLocalDataMigrated();
          return serverRequest(`${storePath}/${encodeURIComponent(id)}`, {
            method: 'PATCH',
            body: JSON.stringify(data),
          });
        },
        () => localEntity.update(id, data)
      );
    },

    async delete(id) {
      return withLocalFallback(
        async () => {
          await ensureLocalDataMigrated();
          return serverRequest(`${storePath}/${encodeURIComponent(id)}`, { method: 'DELETE' }).then(() => ({ id }));
        },
        () => localEntity.delete(id)
      );
    },
  };
}

async function remoteRequest(path, options = {}) {
  const response = await fetch(`${SUPABASE_URL}${path}`, {
    ...options,
    headers: {
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
      'Content-Type': 'application/json',
      'x-trip-record-owner': REMOTE_OWNER_ID,
      ...options.headers,
    },
  });

  if (!response.ok) {
    const message = await response.text();
    throw Object.assign(new Error(`Remote database request failed (${response.status}): ${message}`), { status: response.status });
  }

  if (response.status === 204) return null;
  const text = await response.text();
  return text ? JSON.parse(text) : null;
}

function remoteQuery(storeName, extra = '') {
  const owner = encodeURIComponent(REMOTE_OWNER_ID);
  const store = encodeURIComponent(storeName);
  return `/rest/v1/${REMOTE_TABLE}?owner_id=eq.${owner}&store_name=eq.${store}${extra}`;
}

function makeRemoteRow(storeName, record) {
  return {
    owner_id: REMOTE_OWNER_ID,
    store_name: storeName,
    record_id: record.id,
    data: record,
  };
}

function rowToRecord(row) {
  return row?.data;
}

async function fetchRemoteRecords(storeName, signal) {
  const records = [];
  let offset = 0;

  while (true) {
    const rows = await remoteRequest(
      `${remoteQuery(storeName)}&select=data&limit=${REMOTE_PAGE_SIZE}&offset=${offset}`, { signal }
    );
    const pageRecords = rows.map(rowToRecord).filter(Boolean);
    records.push(...pageRecords);
    offset += rows.length;
    if (rows.length < REMOTE_PAGE_SIZE) return records;
  }
}

function makeShareToken() {
  return crypto.randomUUID().replace(/-/g, '');
}

function sanitizeSharedRecord(record) {
  if (!record) return record;
  const { user_id, created_by, ...publicRecord } = record;
  return publicRecord;
}

function normalizePublicSharePayload(payload) {
  if (!payload?.share) return null;
  const share = payload.share;
  const token = share.token || payload.token;
  const groupName = share.group_name || payload.group_name;

  return {
    token,
    share: {
      token,
      group_name: groupName,
      include_details: share.include_details !== false,
      enabled: share.enabled !== false,
      created_date: share.created_date,
      updated_date: share.updated_date,
      owner_name: share.owner_name || share.created_by || '',
    },
    trips: filterActiveTrips(payload.trips || []).map(sanitizeSharedRecord),
    group: sanitizeSharedRecord(payload.group) || null,
  };
}

function makeRemoteEntity(storeName) {
  return {
    async list(sortBy, limit) {
      const records = await fetchRemoteRecords(storeName);
      return sortRecords(records, sortBy).slice(0, normalizeLimit(limit));
    },

    async filter(criteria = {}, sortBy, limit) {
      const records = await this.list(sortBy);
      const filtered = records.filter((record) =>
        Object.entries(criteria).every(([key, value]) => record?.[key] === value)
      );
      return filtered.slice(0, normalizeLimit(limit));
    },

    async get(id) {
      if (!id) return null;
      const rows = await remoteRequest(
        `${remoteQuery(storeName)}&record_id=eq.${encodeURIComponent(id)}&select=data&limit=1`
      );
      return rowToRecord(rows[0]) || null;
    },

    async create(data) {
      const now = new Date().toISOString();
      const record = {
        ...data,
        id: data.id || crypto.randomUUID(),
        created_date: data.created_date || now,
        updated_date: now,
        created_by: data.created_by || localUser.email,
      };

      await remoteRequest(`/rest/v1/${REMOTE_TABLE}`, {
        method: 'POST',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify(makeRemoteRow(storeName, record)),
      });
      return record;
    },

    async update(id, data) {
      const existing = await this.get(id);
      if (!existing) throw new Error(`${storeName} record not found: ${id}`);

      const record = {
        ...existing,
        ...data,
        id,
        updated_date: new Date().toISOString(),
        created_date: existing.created_date,
        created_by: existing.created_by || localUser.email,
      };

      await remoteRequest(
        `${remoteQuery(storeName)}&record_id=eq.${encodeURIComponent(id)}`,
        {
          method: 'PATCH',
          headers: { Prefer: 'return=representation' },
          body: JSON.stringify({ data: record }),
        }
      );
      return record;
    },

    async delete(id) {
      await remoteRequest(
        `${remoteQuery(storeName)}&record_id=eq.${encodeURIComponent(id)}`,
        { method: 'DELETE' }
      );
      return { id };
    },
  };
}

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

async function uploadRemoteFile(file) {
  if (!hasSupabaseConfig || !REMOTE_FILE_BUCKET) {
    return fileToDataUrl(file);
  }

  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
  const path = `${REMOTE_OWNER_ID}/${crypto.randomUUID()}-${safeName}`;
  const response = await fetch(`${SUPABASE_URL}/storage/v1/object/${REMOTE_FILE_BUCKET}/${path}`, {
    method: 'POST',
    headers: {
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
      'Content-Type': file.type || 'application/octet-stream',
      'x-upsert': 'true',
    },
    body: file,
  });

  if (!response.ok) {
    const message = await response.text();
    throw new Error(`Remote file upload failed (${response.status}): ${message}`);
  }

  return `${SUPABASE_URL}/storage/v1/object/public/${REMOTE_FILE_BUCKET}/${path}`;
}

async function uploadServerFile(file) {
  try {
    const response = await fetch(`${SERVER_API_URL}/uploads?fileName=${encodeURIComponent(file.name)}`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': file.type || 'application/octet-stream',
      },
      body: file,
    });

    const contentType = response.headers.get('content-type') || '';
    if (!response.ok) {
      const message = contentType.includes('application/json') ? await response.json() : await response.text();
      const error = new Error(
        typeof message === 'string'
          ? `Server file upload failed (${response.status}): ${message}`
          : message.error || `Server file upload failed (${response.status})`
      );
      error.status = response.status;
      throw error;
    }

    if (!contentType.includes('application/json')) {
      const error = new Error('Server upload API is not available.');
      error.canFallbackToLocal = true;
      throw error;
    }

    return response.json();
  } catch (error) {
    if (isMissingServer(error) || error instanceof TypeError) {
      const uploadError = new Error('Server upload API is not available. The file was not saved on the server.');
      uploadError.canFallbackToLocal = false;
      throw uploadError;
    }
    throw error;
  }
}

const makeEntity = hasSupabaseConfig
  ? makeRemoteEntity
  : shouldUseServerStorage
    ? makeServerEntity
    : makeLocalEntity;
const entities = Object.fromEntries(STORE_NAMES.map((storeName) => [storeName, makeEntity(storeName)]));
const createFavorite = entities.RailFavoriteRoute.create.bind(entities.RailFavoriteRoute);
entities.RailFavoriteRoute.create = async data => {
  const key = favoriteRouteKey(data);
  const existing = (await entities.RailFavoriteRoute.list()).find(item => favoriteRouteKey(item) === key);
  return existing || createFavorite(data);
};


async function fetchSupabasePublicShare(token) {
  const payload = await remoteRequest('/rest/v1/rpc/trip_record_public_share', {
    method: 'POST',
    body: JSON.stringify({ share_token: token }),
  });
  return normalizePublicSharePayload(payload);
}

async function fetchLocalPublicShare(token) {
  const matches = await entities.TripShare.filter({ token }, '-created_date', 1);
  const share = matches.find((item) => item.enabled !== false);
  if (!share) return null;

  const [trips, groups] = await Promise.all([
    entities.Trip.filter({ trip_name: share.group_name }, 'date'),
    share.include_details === false
      ? Promise.resolve([])
      : entities.TripGroup.filter({ name: share.group_name }, '-created_date', 1),
  ]);

  return normalizePublicSharePayload({
    share,
    trips,
    group: groups[0] || null,
  });
}

const shares = {
  async createOrReuseGroupShare(groupName) {
    const cleanGroupName = String(groupName || '').trim();
    if (!cleanGroupName) throw new Error('Group name is required to create a share link.');

    const existing = await entities.TripShare.filter({ group_name: cleanGroupName }, '-created_date', 20);
    const active = existing.find((share) => share.enabled !== false);
    if (active) return active;

    return entities.TripShare.create({
      token: makeShareToken(),
      group_name: cleanGroupName,
      enabled: true,
      include_details: true,
    });
  },

  async fetchPublicShare(token) {
    const cleanToken = String(token || '').trim();
    if (!cleanToken) return null;

    if (hasSupabaseConfig) {
      return fetchSupabasePublicShare(cleanToken);
    }

    if (shouldUseServerStorage) {
      return withLocalFallback(
        async () => normalizePublicSharePayload(
          await serverRequest(`/public-shares/${encodeURIComponent(cleanToken)}`)
        ),
        () => fetchLocalPublicShare(cleanToken)
      );
    }

    return fetchLocalPublicShare(cleanToken);
  },

  async joinShare(token) {
    const payload = await this.fetchPublicShare(token);
    if (!payload) throw new Error('找不到分享連結或連結已停用');

    const existing = await entities.TripShareSubscription.filter({ token: payload.token }, '-created_date', 1);
    const data = {
      token: payload.token,
      group_name: payload.share.group_name,
      owner_name: payload.share.owner_name || '',
      enabled: true,
      joined_date: new Date().toISOString(),
    };

    if (existing[0]?.id) {
      return entities.TripShareSubscription.update(existing[0].id, data);
    }
    return entities.TripShareSubscription.create(data);
  },

  async listSubscriptions() {
    const subscriptions = await entities.TripShareSubscription.list('-created_date', 100);
    return subscriptions.filter((subscription) => subscription.enabled !== false);
  },

  async listJoinedSharePayloads() {
    const subscriptions = await this.listSubscriptions();
    const payloads = await Promise.all(subscriptions.map(async (subscription) => {
      try {
        return await this.fetchPublicShare(subscription.token);
      } catch (error) {
        console.warn('Failed to load shared trip subscription:', error);
        return null;
      }
    }));
    return payloads.filter(Boolean);
  },
};

const db = {
  storageMode: hasSupabaseConfig ? 'supabase' : shouldUseServerStorage ? 'server' : 'local',
  cache: deviceCache,
  home: {
    // Read the selected backend directly. A failed server read must not replace
    // an account's cached trips with an unrelated local fallback database.
    async listOwned() {
      await ensureLocalDataMigrated();
      const read = name => hasSupabaseConfig
        ? withReadTimeout(signal => fetchRemoteRecords(name, signal))
        : shouldUseServerStorage
          ? withReadTimeout(signal => serverRequest(`/${name}`, { signal }))
          : makeLocalEntity(name).list();
      const [trips, settings] = await Promise.all([read('Trip'), read('TripSettings')]);
      return { trips: sortRecords(trips, '-date'), settings: sortRecords(settings, '-created_date')[0] || null, syncedAt: Date.now() };
    },
    async listShares() {
      if (!hasSupabaseConfig && !shouldUseServerStorage) {
        return { payloads: await shares.listJoinedSharePayloads(), syncedAt: Date.now() };
      }
      const subscriptions = hasSupabaseConfig
        ? await withReadTimeout(signal => fetchRemoteRecords('TripShareSubscription', signal))
        : await withReadTimeout(signal => serverRequest('/TripShareSubscription', { signal }));
      const payloads = await Promise.all(sortRecords(subscriptions, '-created_date').slice(0, 100).filter(item => item.enabled !== false).map(item => withReadTimeout(async signal => {
        if (!hasSupabaseConfig) {
          return normalizePublicSharePayload(await serverRequest(`/public-shares/${encodeURIComponent(item.token)}`, { signal, allowMissing: true }));
        }
        return normalizePublicSharePayload(await remoteRequest('/rest/v1/rpc/trip_record_public_share', {
          method: 'POST', signal, body: JSON.stringify({ share_token: item.token }),
        }));
      })));
      return { payloads: payloads.filter(Boolean), syncedAt: Date.now() };
    },
  },
  auth: {
    useCachedSession(user) {
      if (shouldUseServerStorage && !hasSupabaseConfig) {
        activeServerUser = user;
        serverSessionVerified = false;
      }
    },
    async isAuthenticated() {
      if (!shouldUseServerStorage || hasSupabaseConfig) return true;
      await serverRequest('/auth/me');
      return true;
    },
    async me() {
      if (shouldUseServerStorage && !hasSupabaseConfig) {
        const revision = ++serverAuthRevision;
        const user = await withReadTimeout(signal => serverRequest('/auth/me', { signal }));
        if (revision === serverAuthRevision) {
          activeServerUser = user;
          serverSessionVerified = true;
        }
        return user;
      }
      return {
        ...localUser,
        id: hasSupabaseConfig ? REMOTE_OWNER_ID : localUser.id,
        email: hasSupabaseConfig ? `${REMOTE_OWNER_ID}@trip-record` : localUser.email,
      };
    },
    async login({ email, password }) {
      serverAuthRevision += 1;
      if (shouldUseServerStorage && !hasSupabaseConfig) {
        const user = await serverRequest('/auth/login', {
          method: 'POST',
          body: JSON.stringify({ email, password }),
        });
        activeServerUser = user;
        serverSessionVerified = true;
        return user;
      }
      return localUser;
    },
    async register({ email, password, full_name }) {
      serverAuthRevision += 1;
      if (shouldUseServerStorage && !hasSupabaseConfig) {
        const user = await serverRequest('/auth/register', {
          method: 'POST',
          body: JSON.stringify({ email, password, full_name }),
        });
        activeServerUser = user;
        serverSessionVerified = true;
        return user;
      }
      return localUser;
    },
    async logout() {
      serverAuthRevision += 1;
      if (shouldUseServerStorage && !hasSupabaseConfig) {
        await serverRequest('/auth/logout', { method: 'POST' });
      }
      activeServerUser = null;
      serverSessionVerified = false;
      await deviceCache.clear();
      return true;
    },
    redirectToLogin() {
      return true;
    },
  },
  entities,
  shares,
  railJourneys: {
    async save(request) {
      if (hasSupabaseConfig) {
        const { prepareRailSave } = await import('../lib/railSave.js');
        const names = ['Trip', 'TripSettings', 'RailJourney', 'RailSaveOperation'];
        const values = await Promise.all(names.map(name => fetchRemoteRecords(name)));
        const raw = Object.fromEntries(names.map((name, index) => [name, values[index]]));
        const user = { id: REMOTE_OWNER_ID, email: localUser.email };
        const normalized = Object.fromEntries(names.map(name => [name, raw[name].map(record => ({ ...record, user_id: user.id }))]));
        const prepared = prepareRailSave(normalized, request, user);
        if (prepared.replay) return prepared.result;
        return remoteRequest('/rest/v1/rpc/trip_record_save_rail_journey', {
          method: 'POST',
          body: JSON.stringify({ record_table: REMOTE_TABLE, save_request: request,
            prepared_changes: prepared.changes, save_result: prepared.result }),
        });
      }
      if (!shouldUseServerStorage || railBackend === 'local') {
        const { saveRailToIndexedDb } = await import('../lib/railIndexedDb.js');
        return saveRailToIndexedDb(await openDatabase(), request, localUser);
      }
      // No fallback after issuing a mutation: retry the same operation ID if
      // the response is lost. The server stores its receipt atomically.
      return serverRequest('/rail-journeys', { method: 'POST', body: JSON.stringify(request) });
    },
  },
  notifications: {
    async config() {
      if (hasSupabaseConfig || !shouldUseServerStorage) return { supported: false };
      return serverRequest('/notifications/config');
    },
    async status(endpoint) {
      return serverRequest('/notifications/status', { method: 'POST', body: JSON.stringify({ endpoint }) });
    },
    async subscribe(subscription, reminder_minutes, time_zone, rail_updates) {
      return serverRequest('/notifications/subscribe', {
        method: 'POST', body: JSON.stringify({ subscription, reminder_minutes, time_zone, rail_updates }),
      });
    },
    async unsubscribe(endpoint) {
      return serverRequest('/notifications/unsubscribe', { method: 'POST', body: JSON.stringify({ endpoint }) });
    },
    async test(endpoint) {
      return serverRequest('/notifications/test', { method: 'POST', body: JSON.stringify({ endpoint }) });
    },
  },
  railRealtime: {
    async lookup(trips, refresh_profile = null) {
      return serverRequest('/realtime/rail', {
        method: 'POST', body: JSON.stringify({ trips, refresh_profile }),
      });
    },
  },
  integrations: {
    Core: {
      async UploadFile({ file }) {
        if (!file) return { file_url: '' };
        if (hasSupabaseConfig) {
          const file_url = await uploadRemoteFile(file);
          return { file_url, file_name: file.name, stored_file_name: '', file_type: file.type };
        }
        if (shouldUseServerStorage) {
          return uploadServerFile(file);
        }
        const file_url = await fileToDataUrl(file);
        return { file_url, file_name: file.name, stored_file_name: '', file_type: file.type };
      },
    },
  },
};

export { db };
export default db;
