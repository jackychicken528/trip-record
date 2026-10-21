const DATABASE = 'trip-record-device-cache';
const STORE = 'entries';
const SESSION_MAX_AGE = 30 * 24 * 60 * 60 * 1000;

// Keep downloaded server data separate from the editable IndexedDB backend.
// A cache entry must never become a local write or a migration source.
export function createDeviceCache(scope, { indexedDB = globalThis.indexedDB, now = Date.now } = {}) {
  let database;
  let generation = 0;
  let acceptingWrites = true;
  const key = (owner, part) => JSON.stringify([scope, owner, part]);

  async function open() {
    if (!indexedDB) return null;
    if (!database) {
      database = new Promise(resolve => {
        const request = indexedDB.open(DATABASE, 1);
        const timer = setTimeout(() => resolve(null), 1000);
        request.onupgradeneeded = () => {
          if (!request.result.objectStoreNames.contains(STORE)) request.result.createObjectStore(STORE, { keyPath: 'key' });
        };
        request.onsuccess = () => {
          clearTimeout(timer);
          request.result.onversionchange = () => { request.result.close(); database = undefined; };
          resolve(request.result);
        };
        request.onerror = request.onblocked = () => { clearTimeout(timer); resolve(null); };
      });
    }
    return database;
  }

  async function transaction(mode, operation) {
    try {
      const db = await open();
      if (!db) return null;
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE, mode);
        const request = operation(tx.objectStore(STORE));
        tx.oncomplete = () => resolve(request?.result ?? true);
        tx.onerror = tx.onabort = () => reject(tx.error);
      });
    } catch {
      // Disabled storage and quota errors must not prevent online use.
      return null;
    }
  }

  const read = async (owner, part) => (await transaction('readonly', store => store.get(key(owner, part))))?.value ?? null;
  async function write(owner, part, value) {
    const started = generation;
    await open();
    if (started !== generation) return;
    return transaction('readwrite', store => started === generation ? store.put({ key: key(owner, part), scope, value }) : undefined);
  }

  async function clear() {
    generation += 1;
    acceptingWrites = false;
    return transaction('readwrite', store => {
      const cursor = store.openCursor();
      cursor.onsuccess = () => {
        const entry = cursor.result;
        if (!entry) return;
        if (entry.value.scope === scope) entry.delete();
        entry.continue();
      };
    });
  }

  return {
    async readSession() {
      const session = await read('', 'session');
      if (!session?.user?.id || !Number.isFinite(session.savedAt) || now() - session.savedAt > SESSION_MAX_AGE) return null;
      return session.user;
    },
    async saveSession(user) {
      if (!user?.id) return;
      const started = generation;
      const previous = await read('', 'session');
      if (started !== generation) return;
      if (previous?.user?.id && previous.user.id !== user.id) await clear();
      acceptingWrites = true;
      return write('', 'session', { user, savedAt: now() });
    },
    readHome: async userId => {
      const [owned, shares] = await Promise.all([read(userId, 'owned'), read(userId, 'shares')]);
      return {
        owned: Array.isArray(owned?.trips) && Number.isFinite(owned.syncedAt) ? owned : null,
        shares: Array.isArray(shares?.payloads) && Number.isFinite(shares.syncedAt) ? shares : null,
      };
    },
    writeOwned: (userId, data) => acceptingWrites ? write(userId, 'owned', data) : undefined,
    writeShares: (userId, data) => acceptingWrites ? write(userId, 'shares', data) : undefined,
    clear,
  };
}
