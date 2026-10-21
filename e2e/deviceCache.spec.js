import { test, expect } from '@playwright/test';

async function seed(page) {
  const auth = await page.request.post('/api/trip-record/auth/register', { data: {
    email: `${crypto.randomUUID()}@device-cache.test`, password: 'test-password',
  } });
  expect(auth.ok()).toBeTruthy();
  const response = await page.request.post('/api/trip-record/Trip', { data: {
    date: '2099-01-01', category: '航空', service_name: 'Cached Express',
    departure_station: 'Tokyo', arrival_station: 'Osaka',
  } });
  expect(response.ok()).toBeTruthy();
  return response.json();
}

async function cacheEntries(page) {
  return page.evaluate(() => new Promise(resolve => {
    const request = indexedDB.open('trip-record-device-cache', 1);
    request.onsuccess = () => {
      const db = request.result;
      const entries = db.transaction('entries').objectStore('entries').getAll();
      entries.onsuccess = () => { db.close(); resolve(entries.result); };
    };
  }));
}

async function openAndCache(page) {
  await page.goto('/');
  await expect(page.getByText('Cached Express', { exact: true })).toBeVisible();
  await expect(page.getByTestId('trip-sync-status')).toBeHidden();
  await expect.poll(async () => (await cacheEntries(page)).length).toBe(3);
}

test('repeat visits display saved trips before session and data requests finish, then replace them with fresh data', async ({ page }) => {
  const trip = await seed(page);
  await openAndCache(page);
  await page.request.patch(`/api/trip-record/Trip/${trip.id}`, { data: { service_name: 'Fresh Express' } });
  let releaseAuth;
  const authGate = new Promise(resolve => { releaseAuth = resolve; });
  let releaseTrips;
  const tripsGate = new Promise(resolve => { releaseTrips = resolve; });
  await page.route('**/api/trip-record/auth/me', async route => { await authGate; await route.continue(); });
  await page.route('**/api/trip-record/Trip', async route => { await tripsGate; await route.continue(); });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.getByText('Cached Express', { exact: true })).toBeVisible();
  await expect(page.getByTestId('trip-sync-status')).toContainText('資料可能不是最新。');
  await expect(page.getByTestId('trip-sync-status')).toContainText('上次同步：');
  await expect(page.getByRole('button', { name: '新增行程', exact: true }).first()).toBeDisabled();
  releaseAuth();
  await expect(page.getByRole('button', { name: '新增行程', exact: true }).first()).toBeEnabled();
  await expect(page.getByText('Cached Express', { exact: true })).toBeVisible();
  releaseTrips();
  await expect(page.getByText('Fresh Express', { exact: true })).toBeVisible();
  await expect(page.getByTestId('trip-sync-status')).toBeHidden();
});

test('slow shared itineraries and duration maintenance do not block the owned trip list', async ({ page }) => {
  const trip = await seed(page);
  await page.request.patch(`/api/trip-record/Trip/${trip.id}`, { data: { departure_time: '08:00', arrival_time: '09:00' } });
  let release;
  let writes = 0;
  const gate = new Promise(resolve => { release = resolve; });
  await page.route('**/api/trip-record/Trip/*', async route => {
    if (route.request().method() === 'PATCH') { writes++; await gate; }
    await route.continue();
  });
  await page.route('**/api/trip-record/TripShareSubscription', route => route.fulfill({ json: [{ token: 'slow-share' }] }));
  await page.route('**/api/trip-record/public-shares/slow-share', async route => {
    await gate;
    await route.fulfill({ json: { share: { token: 'slow-share', group_name: 'Shared holiday' }, trips: [] } });
  });
  await page.goto('/');
  await expect(page.getByText('Cached Express', { exact: true })).toBeVisible();
  await expect(page.getByTestId('trip-sync-status')).toBeVisible();
  await expect.poll(() => writes).toBeGreaterThan(0);
  release();
  await expect(page.getByTestId('trip-sync-status')).toBeHidden();
});

test('failed refreshes preserve saved trips and freshness warning until a successful retry', async ({ page }) => {
  await seed(page);
  await openAndCache(page);
  await page.route('**/api/trip-record/**', route => route.abort('internetdisconnected'));
  await page.reload();
  await expect(page.getByText('Cached Express', { exact: true })).toBeVisible();
  await expect(page.getByTestId('trip-sync-status')).toBeVisible();
  await expect(page.getByRole('button', { name: '新增行程', exact: true }).first()).toBeDisabled();
  await page.unroute('**/api/trip-record/**');
  await page.getByTestId('trip-sync-status').getByRole('button', { name: '重試' }).click();
  await expect(page.getByTestId('trip-sync-status')).toBeHidden();
  await expect(page.getByRole('button', { name: '新增行程', exact: true }).first()).toBeEnabled();
});

test('a failed shared refresh keeps saved shared trips while owned trips update, then removes revoked shares', async ({ page }) => {
  const trip = await seed(page);
  let shareState = 'available';
  await page.route('**/api/trip-record/TripShareSubscription', route => route.fulfill({ json: [{ token: 'saved-share' }] }));
  await page.route('**/api/trip-record/public-shares/saved-share', async route => {
    if (shareState === 'failed') return route.abort('internetdisconnected');
    if (shareState === 'revoked') return route.fulfill({ status: 404, json: { error: 'Share disabled' } });
    return route.fulfill({ json: {
      share: { token: 'saved-share', group_name: 'Holiday' },
      trips: [{ id: 'shared-train', date: '2099-01-02', category: '航空', service_name: 'Shared Express', departure_station: 'Osaka', arrival_station: 'Seoul' }],
    } });
  });
  await openAndCache(page);
  await expect(page.getByText('Shared Express', { exact: true })).toBeVisible();
  await page.request.patch(`/api/trip-record/Trip/${trip.id}`, { data: { service_name: 'Fresh Express' } });
  shareState = 'failed';
  await page.reload();
  await expect(page.getByText('Fresh Express', { exact: true })).toBeVisible();
  await expect(page.getByText('Shared Express', { exact: true })).toBeVisible();
  await expect(page.getByTestId('trip-sync-status')).toContainText('無法更新共享行程。');
  shareState = 'revoked';
  await page.getByTestId('trip-sync-status').getByRole('button', { name: '重試' }).click();
  await expect(page.getByTestId('trip-sync-status')).toBeHidden();
  await expect(page.getByText('Shared Express', { exact: true })).toBeHidden();
});

test('expired sessions clear private snapshots and another account never sees them', async ({ page }) => {
  await seed(page);
  await openAndCache(page);
  await page.route('**/api/trip-record/auth/me', route => route.fulfill({ status: 401, json: { error: 'Session expired' } }));
  await page.reload();
  await expect(page.getByRole('heading', { name: '歡迎回來', exact: true })).toBeVisible();
  await expect.poll(async () => (await cacheEntries(page)).length).toBe(0);
  await page.unroute('**/api/trip-record/auth/me');
  await page.request.post('/api/trip-record/auth/register', { data: {
    email: `${crypto.randomUUID()}@another-account.test`, password: 'test-password',
  } });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: '我的行程', exact: true })).toBeVisible();
  await expect(page.getByText('Cached Express', { exact: true })).toBeHidden();
  await page.goto('/settings');
  await page.getByRole('button', { name: '登出', exact: true }).click();
  await expect(page.getByRole('heading', { name: '歡迎回來', exact: true })).toBeVisible();
  await expect.poll(async () => (await cacheEntries(page)).length).toBe(0);
});

for (const width of [1440, 390]) {
  test(`blue Add menu offers manual, text and train-search entry at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 });
    await seed(page);
    await openAndCache(page);
    const add = page.getByRole('button', { name: '新增行程', exact: true }).first();
    await add.click();
    await expect(page.getByRole('menuitem')).toHaveCount(3);
    await page.getByRole('menuitem', { name: '手動輸入', exact: true }).click();
    await expect(page.getByLabel('行程名稱（用於分組）')).toBeVisible();
    await page.getByRole('button', { name: '關閉', exact: true }).last().click();
    await add.click();
    await page.getByRole('menuitem', { name: '從文字匯入', exact: true }).click();
    await expect(page.getByRole('dialog', { name: '文字匯入', exact: true })).toBeVisible();
    await page.getByRole('button', { name: '關閉', exact: true }).last().click();
    await page.getByRole('button', { name: '更多行程操作', exact: true }).click();
    await expect(page.getByRole('menuitem', { name: '從文字匯入', exact: true })).toHaveCount(0);
    await expect(page.getByRole('menuitem', { name: '搜尋列車', exact: true })).toHaveCount(0);
    await page.getByRole('menu').press('Escape');
    await expect(page.getByRole('menu')).toBeHidden();
    await add.click();
    await page.getByRole('menuitem', { name: '從列車搜尋匯入', exact: true }).click();
    await expect(page).toHaveURL(/\/rail$/);
    await expect(page.getByRole('heading', { name: '列車搜尋', exact: true })).toBeVisible();
  });
}

test('installed app shell and account snapshots allow a fully offline repeat visit', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, serviceWorkers: 'allow' });
  const page = await context.newPage();
  try {
    await seed(page);
    await openAndCache(page);
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
    await expect.poll(() => page.evaluate(async () => {
      const cache = await caches.open('trip-record-offline-v2');
      const urls = (await cache.keys()).map(request => request.url);
      return urls.some(url => /\/assets\/Home-.*\.js$/.test(url)) && urls.some(url => /\/assets\/index-.*\.js$/.test(url));
    })).toBe(true);
    await context.setOffline(true);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.getByText('Cached Express', { exact: true })).toBeVisible();
    await expect(page.getByTestId('trip-sync-status')).toContainText('目前離線');
    await expect(page.getByRole('button', { name: '新增行程', exact: true }).first()).toBeDisabled();
  } finally { await context.close(); }
});
