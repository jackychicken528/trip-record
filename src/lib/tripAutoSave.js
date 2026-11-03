// Each trip has one writer. While a request is running, merge later edits and
// keep the newest value for each field. The queue outlives individual editors.
// With `delay`, edits wait for a pause in typing (at most `maxWait`) before
// saving, so every keystroke does not trigger a request and a list/map update.
export function createTripAutoSaver(save, {
  onSaved = (_saved) => {},
  onError = (_error, _id) => {},
  delay = 0,
  maxWait = 5000,
} = {}) {
  const entries = new Map();

  async function drain(id, entry) {
    clearTimer(entry);
    entry.running = true;
    while (entry.waiters.length) {
      const updates = { ...entry.failed, ...entry.pending };
      const waiters = entry.waiters;
      entry.pending = {};
      entry.failed = {};
      entry.waiters = [];
      try {
        const saved = await save(id, updates);
        onSaved(saved);
        waiters.forEach(waiter => waiter.resolve(saved));
      } catch (error) {
        entry.failed = updates;
        onError(error, id);
        waiters.forEach(waiter => waiter.reject(error));
      }
      // Edits made during the request wait for their own pause in typing.
      if (delay > 0 && entry.waiters.length) {
        entry.running = false;
        schedule(id, entry);
        return;
      }
    }
    entry.running = false;
    if (!Object.keys(entry.failed).length) entries.delete(id);
  }

  function clearTimer(entry) {
    if (entry.timer) clearTimeout(entry.timer);
    entry.timer = null;
    entry.firstQueuedAt = null;
  }

  function schedule(id, entry) {
    const now = Date.now();
    if (entry.firstQueuedAt == null) entry.firstQueuedAt = now;
    if (entry.timer) clearTimeout(entry.timer);
    const wait = Math.max(0, Math.min(delay, entry.firstQueuedAt + maxWait - now));
    entry.timer = setTimeout(() => { void drain(id, entry); }, wait);
  }

  function enqueue(id, updates, { immediate = false } = {}) {
    let entry = entries.get(id);
    if (!entry) {
      entry = { running: false, pending: {}, failed: {}, waiters: [], timer: null, firstQueuedAt: null };
      entries.set(id, entry);
    }
    Object.assign(entry.pending, updates);
    return new Promise((resolve, reject) => {
      entry.waiters.push({ resolve, reject });
      if (entry.running) return;
      if (delay > 0 && !immediate) schedule(id, entry);
      else void drain(id, entry);
    });
  }

  return {
    enqueue,
    retry(id) {
      return entries.has(id) ? enqueue(id, {}, { immediate: true }) : Promise.resolve();
    },
    isPending: () => [...entries.values()].some(entry => entry.running || entry.timer),
  };
}
