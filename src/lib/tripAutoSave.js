// Each trip has one writer. While a request is running, merge later edits and
// keep the newest value for each field. The queue outlives individual editors.
export function createTripAutoSaver(save, { onSaved = (_saved) => {}, onError = (_error, _id) => {} } = {}) {
  const entries = new Map();

  async function drain(id, entry) {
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
    }
    entry.running = false;
    if (!Object.keys(entry.failed).length) entries.delete(id);
  }

  function enqueue(id, updates) {
    let entry = entries.get(id);
    if (!entry) {
      entry = { running: false, pending: {}, failed: {}, waiters: [] };
      entries.set(id, entry);
    }
    Object.assign(entry.pending, updates);
    return new Promise((resolve, reject) => {
      entry.waiters.push({ resolve, reject });
      if (!entry.running) void drain(id, entry);
    });
  }

  return {
    enqueue,
    retry(id) {
      return entries.has(id) ? enqueue(id, {}) : Promise.resolve();
    },
    isPending: () => [...entries.values()].some(entry => entry.running),
  };
}
