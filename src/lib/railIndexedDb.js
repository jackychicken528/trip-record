import { t } from './i18n.js';
import { prepareRailSave } from './railSave.js';

export const RAIL_TRANSACTION_STORES = ['Trip', 'TripSettings', 'RailJourney', 'RailSaveOperation'];

export function saveRailToIndexedDb(database, request, user) {
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(RAIL_TRANSACTION_STORES, 'readwrite');
    const stores = {};
    let result;
    let failure;
    let pending = RAIL_TRANSACTION_STORES.length;
    for (const name of RAIL_TRANSACTION_STORES) {
      const read = transaction.objectStore(name).getAll();
      read.onsuccess = () => {
        stores[name] = read.result.map(record => ({ ...record, user_id: record.user_id || user.id }));
        if (--pending) return;
        try {
          const prepared = prepareRailSave(stores, request, user);
          result = prepared.result;
          if (prepared.replay) return;
          prepared.changes.trips.forEach(trip => transaction.objectStore('Trip').put(trip));
          transaction.objectStore('RailJourney').put(prepared.changes.journey);
          transaction.objectStore('RailSaveOperation').put(prepared.changes.operation);
        } catch (error) {
          failure = error;
          transaction.abort();
        }
      };
    }
    transaction.oncomplete = () => resolve(result);
    transaction.onabort = transaction.onerror = () => reject(failure || transaction.error || new Error(t("行程未能儲存。")));
  });
}
