import { test, expect } from '@playwright/test';
import { A, B, DAY, train, journey } from '../test-support/railFixtures.js';

// Route searches use Transitous (MOTIS); requests go through the server relay,
// or straight to the public API when the relay is unavailable.
const TRANSITOUS_ROUTES = ['**/api/trip-record/routing/transit/**', 'https://api.transitous.org/**'];
const motisStop = station => ({ type: 'STOP', id: station.id, name: station.station.replace(/ \(.*\)$/, ''),
  lat: station.geocoordinates.lat, lon: station.geocoordinates.lon, country: 'DE', tz: 'Europe/Berlin', modes: ['LONG_DISTANCE'] });
const isPlan = url => /\/plan$/.test(new URL(url).pathname);
function motisItinerary(hour, name) {
  // Berlin is UTC+1 on the fixture day.
  const time = value => `${DAY}T${String(value - 1).padStart(2, '0')}:00:00Z`;
  const place = (station, value) => ({ ...motisStop(station), stopId: station.id, vertexType: 'TRANSIT',
    scheduledDeparture: time(value), departure: time(value), scheduledArrival: time(value), arrival: time(value) });
  return { legs: [{ mode: 'LONG_DISTANCE', from: place(A, hour), to: place(B, hour + 1), startTime: time(hour), endTime: time(hour + 1),
    scheduledStartTime: time(hour), scheduledEndTime: time(hour + 1), tripId: name, displayName: name,
    agencyName: 'DB', headsign: 'Hamburg', intermediateStops: [] }] };
}
async function mockTransitous(page, plan) {
  for (const pattern of TRANSITOUS_ROUTES) {
    await page.route(pattern, async route => {
      const url = new URL(route.request().url());
      if (isPlan(url)) { await plan(route, url); return; }
      const text = (url.searchParams.get('text') || '').toLowerCase();
      await route.fulfill({ json: text.includes('ber') ? [motisStop(A)] : text.includes('ham') ? [motisStop(B)] : [] });
    });
  }
}

async function setup(page) {
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  const response = await page.request.post('/api/trip-record/auth/register', { data: { email: `${crypto.randomUUID()}@rail-ui.test`, password: 'test-password' } });
  expect(response.ok()).toBeTruthy();
  await page.request.post('/api/trip-record/TripSettings', { data: { transport_types: [
    { id: 'main-rail', name: '鐵路', icon: 'train', subtypes: [{ id: 'special-rapid', name: '特別快速', color: '#123456' }] },
  ] } });
  // Saved trips get a rail route from BRouter (relay or public) or a road route from OSRM.
  for (const pattern of ['**/api/trip-record/routing/rail/brouter**', 'https://brouter.de/**']) {
    await page.route(pattern, route => route.fulfill({ json: { type: 'FeatureCollection', features: [{ type: 'Feature',
      geometry: { type: 'LineString', coordinates: [[13.369, 52.525], [11.5, 53.1], [10.007, 53.553]] },
      properties: { 'track-length': '289000', 'total-time': '6000' } }] } }));
  }
  await page.route('https://router.project-osrm.org/**', route => route.fulfill({ json: { code: 'Ok', routes: [{ distance: 290000, duration: 9000,
    geometry: { type: 'LineString', coordinates: [[13.369, 52.525], [10.007, 53.553]] } }] } }));
  let timetableCalls = 0;
  await mockTransitous(page, async (route, url) => {
    timetableCalls++;
    const picker = url.searchParams.get('maxTransfers') === '0';
    const earlier = url.searchParams.get('arriveBy') === 'true';
    await route.fulfill({ json: { itineraries: Array.from({ length: 5 }, (_, index) => {
      const hour = picker && earlier ? 4 + index : picker ? 11 + index : 10 + index;
      const service = `${index % 2 ? 'Regional Express' : 'Intercity'} ${picker ? earlier ? 200 + index : 300 + index : 100 + index}`;
      return motisItinerary(hour, service);
    }) } });
  });
  // Eurail stays the source for station names of legacy trips and for the
  // reservation check of each Transitous train.
  await page.route('https://api.timetable.eurail.com/v2/**', async route => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/locations')) {
      const query = url.searchParams.get('input').toLowerCase();
      await route.fulfill({ json: query.includes('ber') ? [A] : query.includes('ham') ? [B] : [] }); return;
    }
    const picker = url.searchParams.get('maxChange') === '0';
    const earlier = url.searchParams.get('arrival') === 'true';
    await route.fulfill({ json: Array.from({ length: 5 }, (_, index) => {
      const hour = picker && earlier ? 4 + index : picker ? 11 + index : 10 + index;
      const service = `${picker ? earlier ? 'earlier' : 'later' : 'initial'}-${index}`;
      const leg = train(A, B, `${String(hour).padStart(2,'0')}:00`, `${String(hour+1).padStart(2,'0')}:00`, service);
      leg.transport.type = index % 2 ? 'Regional Express' : 'Intercity';
      return journey([leg], service);
    }) });
  });
  await page.goto('/rail');
  await expect(page.getByRole('heading', { name: '交通搜尋', exact: true })).toBeVisible();
  return { errors, calls: () => timetableCalls };
}
async function stations(page) {
  await page.getByRole('combobox', { name: '出發站', exact: true }).fill('Berlin');
  await page.getByRole('option', { name: /Berlin/ }).click();
  await page.getByRole('combobox', { name: '到達站', exact: true }).fill('Hamburg');
  await page.getByRole('option', { name: /Hamburg/ }).click();
}

for (const viewport of [{ width: 1440, height: 1000 }, { width: 390, height: 844 }]) {
  test(`search, favourite, save, cancel and replace a train at ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.emulateMedia({ colorScheme: viewport.width < 768 ? 'dark' : 'light' });
    const { errors, calls } = await setup(page);
    await stations(page);
    await page.getByLabel('出發日期', { exact: true }).fill(DAY);
    await page.getByLabel('出發時間（24 小時制）', { exact: true }).fill('09:00');
    await page.getByRole('button', { name: '☆ 儲存目前路線', exact: true }).click();
    await expect(page.locator('.rail-favorite')).toHaveCount(1);
    await page.getByRole('button', { name: '交換出發站及到達站' }).click();
    expect(calls()).toBe(0);
    await page.locator('.rail-favorite button').first().click();
    await expect(page.locator('.journey-card')).toHaveCount(5);
    expect(calls()).toBeGreaterThan(0);
    await expect(page.getByRole('combobox', { name: '出發站', exact: true })).toHaveValue(/Berlin/);
    await expect(page.getByLabel('出發日期', { exact: true })).toHaveValue(DAY);
    await expect(page.getByLabel('出發時間（24 小時制）', { exact: true })).toHaveValue('09:00');
    const scrollPage = page.locator('.app-page.rail-planner-page');
    await expect(scrollPage).toHaveCSS('overflow-y', 'auto');
    await page.mouse.wheel(0, 900);
    await expect.poll(() => scrollPage.evaluate(element => element.scrollTop)).toBeGreaterThan(0);
    await page.locator('.journey-card').first().locator('summary').first().click();
    await page.screenshot({ path: `/tmp/trip-record-rail-results-${viewport.width}.png`, fullPage: true });
    await page.getByRole('button', { name: '加入行程', exact: true }).first().click();
    let dialog = page.getByRole('dialog', { name: '加入行程', exact: true });
    await dialog.locator('input[list="rail-group-names"]').fill('UI 測試路線');
    await dialog.getByRole('button', { name: '加入行程', exact: true }).click();
    await expect(dialog).toBeHidden();
    const original = (await (await page.request.get('/api/trip-record/Trip')).json())[0];
    expect(original.departure_station_id).toBe('A'); expect(original.departure_tz_offset).toBe(1);
    expect(original.category).toBe('Intercity'); expect(original.category_id).toBeNull();
    expect(original.kml_url).toMatch(/\.geojson$/); expect(original.kml_file_name).toMatch(/^generated-train-route-/);
    const routeFile = await (await page.request.get(original.kml_url)).json();
    expect(routeFile.features[0].geometry.coordinates).toHaveLength(3);
    await page.getByRole('button', { name: '返回行程列表', exact: true }).click();
    await page.getByRole('button', { name: /Berlin.*Hamburg/ }).first().click();
    await page.getByRole('button', { name: '編輯基本資料', exact: true }).click();
    await expect(page.getByRole('combobox', { name: '類型' })).toContainText('Intercity');
    await page.getByRole('button', { name: '完成', exact: true }).click();
    await page.getByRole('button', { name: '關閉', exact: true }).click();
    await page.getByRole('button', { name: /Berlin.*Hamburg/ }).first().click();
    await page.getByRole('button', { name: '較早／較晚列車', exact: true }).click();
    dialog = page.getByRole('dialog', { name: '較早／較晚列車', exact: true });
    await expect(dialog.locator('.train-choice-row:not(.is-current)')).toHaveCount(10);
    await expect(page).toHaveURL('/');
    await expect(page.getByRole('form', { name: '列車路線搜尋' })).toHaveCount(0);
    if (viewport.width < 768) {
      const surface = await dialog.locator('.train-choice-row:not(.is-current)').first().evaluate(element => getComputedStyle(element).backgroundColor);
      expect(surface).not.toBe('rgb(255, 255, 255)');
    }
    await dialog.locator('.train-choice-row:not(.is-current)').last().click();
    await expect(dialog).toBeHidden();
    dialog = page.getByRole('dialog', { name: '預覽列車變更', exact: true });
    await expect(dialog.getByText('保留 0 筆 · 新增 1 筆 · 移至垃圾桶 1 筆')).toBeVisible();
    await dialog.getByRole('button', { name: '取消', exact: true }).click();
    expect((await (await page.request.get('/api/trip-record/Trip')).json()).filter(trip => !trip.trashed_at)).toHaveLength(1);
    await page.getByRole('dialog', { name: '較早／較晚列車', exact: true }).locator('.train-choice-row:not(.is-current)').last().click();
    dialog = page.getByRole('dialog', { name: '預覽列車變更', exact: true });
    await dialog.getByRole('button', { name: '套用變更', exact: true }).click();
    await expect(dialog).toBeHidden();
    const saved = await (await page.request.get('/api/trip-record/Trip')).json();
    expect(saved.find(trip => trip.id === original.id).trashed_at).toBeTruthy();
    expect(saved.filter(trip => !trip.trashed_at)).toHaveLength(1);
    const replacement = saved.find(trip => !trip.trashed_at);
    await expect(page).toHaveURL('/');
    await expect(page.getByLabel('行程詳情', { exact: true })).toContainText(replacement.service_name);
    await page.reload();
    await page.getByRole('button', { name: /Berlin.*Hamburg/ }).first().click();
    await page.getByRole('button', { name: '較早／較晚列車', exact: true }).click();
    await expect(page.getByRole('dialog', { name: '較早／較晚列車', exact: true })).toBeVisible();
    await page.getByRole('button', { name: '關閉', exact: true }).click();
    // The active replacement survives reload; a stale URL cannot revive its predecessor.
    await page.goto(`/rail?trip=${original.id}`);
    await expect(page.getByText('找不到可編輯的列車行程。')).toBeVisible();
    expect(errors).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBeTruthy();
    await page.screenshot({ path: `/tmp/trip-record-rail-${viewport.width}.png`, fullPage: true });
  });
}

test('legacy trains require station resolution and unavailable timetable requests preserve saved trips', async ({ page }) => {
  const { errors } = await setup(page);
  const created = await page.request.post('/api/trip-record/Trip', { data: { date: DAY, category: '普通', service_name: 'Manual IC', departure_station: 'Berlin', arrival_station: 'Hamburg', departure_time: '10:00', arrival_time: '11:00' } });
  const trip = await created.json();
  await page.goto(`/rail?trip=${trip.id}`);
  await expect(page.getByRole('heading', { name: 'Manual IC：確認原列車' })).toBeVisible();
  await stations(page);
  await page.getByRole('button', { name: '搜尋此列車的較早／較晚班次' }).click();
  await expect(page.getByRole('dialog', { name: '較早／較晚列車', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '關閉', exact: true }).click();
  for (const pattern of TRANSITOUS_ROUTES) {
    await page.route(pattern, route => (isPlan(route.request().url())
      ? route.fulfill({ status: 503, json: { error: '時刻表暫時無法使用' } }) : route.fallback()));
  }
  await page.getByRole('button', { name: /搜尋交通/ }).click();
  await expect(page.getByText('時刻表暫時無法使用')).toBeVisible();
  const saved = await (await page.request.get('/api/trip-record/Trip')).json();
  expect(saved).toHaveLength(1); expect(saved[0].trashed_at).toBeUndefined(); expect(errors).toEqual([]);
});

test('legacy train exact station names open alternatives in place', async ({ page }) => {
  const { errors } = await setup(page);
  const created = await page.request.post('/api/trip-record/Trip', { data: { date: DAY, category: '普通',
    service_name: 'Manual IC', departure_station: 'Berlin', arrival_station: 'Hamburg',
    departure_time: '10:00', arrival_time: '11:00', duration_minutes: 60 } });
  const trip = await created.json();
  const requests = [];
  page.on('request', request => { if (isPlan(request.url())) requests.push(new URL(request.url())); });
  await page.goto('/');
  await page.getByRole('button', { name: /Berlin.*Hamburg/ }).first().click();
  await page.getByRole('button', { name: '較早／較晚列車', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '較早／較晚列車', exact: true });
  await expect(dialog.locator('.train-choice-row:not(.is-current)')).toHaveCount(10);
  await expect(page).toHaveURL('/');
  await expect(dialog.getByRole('combobox')).toHaveCount(0);
  expect(requests.length).toBeGreaterThanOrEqual(2);
  for (const url of requests) {
    // Stations resolved from Eurail are routed by their coordinates.
    expect(url.searchParams.get('fromPlace')).toBe(`${A.geocoordinates.lat},${A.geocoordinates.lon}`);
    expect(url.searchParams.get('toPlace')).toBe(`${B.geocoordinates.lat},${B.geocoordinates.lon}`);
    expect(url.searchParams.get('maxTransfers')).toBe('0');
  }
  await dialog.getByRole('button', { name: '關閉', exact: true }).click();
  await expect(dialog).toBeHidden();
  const saved = await (await page.request.get('/api/trip-record/Trip')).json();
  expect(saved).toHaveLength(1); expect(saved[0].id).toBe(trip.id); expect(saved[0].trashed_at).toBeUndefined();
  expect(errors).toEqual([]);
});

test('unmatched legacy stations are confirmed inside the popup without starting a timetable search', async ({ page }) => {
  const { errors, calls } = await setup(page);
  await page.request.post('/api/trip-record/Trip', { data: { date: DAY, category: '普通',
    service_name: 'Manual IC', departure_station: 'Berlin Central', arrival_station: 'Hamburg',
    departure_time: '10:00', arrival_time: '11:00', duration_minutes: 60 } });
  await page.goto('/');
  await page.getByRole('button', { name: /Berlin Central.*Hamburg/ }).first().click();
  await page.getByRole('button', { name: '較早／較晚列車', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '較早／較晚列車', exact: true });
  await expect(dialog.getByRole('combobox', { name: '出發站', exact: true })).toHaveValue('Berlin Central');
  await expect(dialog.getByRole('combobox', { name: '到達站', exact: true })).toHaveValue('Hamburg');
  await expect(page).toHaveURL('/');
  expect(calls()).toBe(0);
  await dialog.getByRole('button', { name: '關閉', exact: true }).click();
  expect(errors).toEqual([]);
});

test('closing the popup aborts pending timetable searches and preserves the original trip', async ({ page }) => {
  const { errors } = await setup(page);
  const created = await page.request.post('/api/trip-record/Trip', { data: { date: DAY, category: '普通',
    service_name: 'Manual IC', departure_station: A.station, arrival_station: B.station,
    departure_station_id: A.id, arrival_station_id: B.id,
    departure_time: '10:00', arrival_time: '11:00', duration_minutes: 60 } });
  const trip = await created.json();
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  let started = 0;
  let aborted = 0;
  page.on('requestfailed', request => { if (isPlan(request.url())) aborted++; });
  for (const pattern of TRANSITOUS_ROUTES) {
    await page.route(pattern, async route => {
      if (!isPlan(route.request().url())) { await route.fallback(); return; }
      started++;
      await pending;
      await route.fulfill({ json: { itineraries: [] } }).catch(() => {});
    });
  }
  await page.goto('/');
  await page.getByRole('button', { name: /Berlin.*Hamburg/ }).first().click();
  await page.getByRole('button', { name: '較早／較晚列車', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '較早／較晚列車', exact: true });
  await expect(dialog.locator('.train-choice-list')).toHaveAttribute('aria-busy', 'true');
  await expect.poll(() => started).toBe(2);
  await dialog.getByRole('button', { name: '關閉', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect.poll(() => aborted).toBe(2);
  release();
  const saved = await (await page.request.get('/api/trip-record/Trip')).json();
  expect(saved).toHaveLength(1); expect(saved[0].id).toBe(trip.id); expect(saved[0].trashed_at).toBeUndefined();
  expect(errors).toEqual([]);
});

test('default stations from settings prefill the transport search', async ({ page }) => {
  const response = await page.request.post('/api/trip-record/auth/register', { data: { email: `${crypto.randomUUID()}@rail-ui.test`, password: 'test-password' } });
  expect(response.ok()).toBeTruthy();
  await mockTransitous(page, route => route.fulfill({ json: { itineraries: [] } }));
  await page.request.post('/api/trip-record/TripSettings', { data: { rail_default_origin: A } });
  await page.goto('/settings');
  await expect(page.getByRole('combobox', { name: '預設出發站', exact: true })).toHaveValue(/Berlin/);
  await page.getByRole('combobox', { name: '預設到達站', exact: true }).fill('Hamburg');
  await page.getByRole('option', { name: /Hamburg/ }).click();
  await expect.poll(async () => (await (await page.request.get('/api/trip-record/TripSettings')).json())[0].rail_default_destination?.id).toBe(B.id);
  await page.goto('/rail');
  await expect(page.getByRole('combobox', { name: '出發站', exact: true })).toHaveValue(/Berlin/);
  await expect(page.getByRole('combobox', { name: '到達站', exact: true })).toHaveValue(/Hamburg/);
});

test('timetable source and debug mode are chosen in settings and shape the route settings', async ({ page }) => {
  const response = await page.request.post('/api/trip-record/auth/register', { data: { email: `${crypto.randomUUID()}@rail-ui.test`, password: 'test-password' } });
  expect(response.ok()).toBeTruthy();
  await page.goto('/rail');
  await page.getByRole('button', { name: /路線設定/ }).click();
  const panel = page.locator('#route-settings');
  // Transitous routes London transfers, station walks and passes itself.
  await expect(panel.getByText('Transitous 交通工具與路線')).toBeVisible();
  await expect(panel.getByText('倫敦轉乘最佳化')).toHaveCount(0);
  await expect(panel.getByText('鄰近車站步行時間')).toHaveCount(0);
  await expect(panel.getByText('排除通行證不適用路線')).toHaveCount(0);
  await expect(panel.getByText('除錯模式')).toHaveCount(0);
  await page.goto('/settings');
  await page.locator('#rail-search-source').click();
  await page.getByRole('option', { name: 'Eurail', exact: true }).click();
  await page.locator('#rail-debug-mode').click();
  await expect.poll(async () => {
    const saved = (await (await page.request.get('/api/trip-record/TripSettings')).json())[0] || {};
    return [saved.rail_search_source, saved.rail_debug_mode];
  }).toEqual(['eurail', true]);
  await page.goto('/rail');
  await page.getByRole('button', { name: /路線設定/ }).click();
  await expect(panel.getByText('Transitous 交通工具與路線')).toHaveCount(0);
  await expect(panel.getByText('倫敦轉乘最佳化')).toBeVisible();
  await expect(panel.getByText('排除通行證不適用路線')).toBeVisible();
  await expect(page.getByRole('button', { name: /路線設定/ })).toContainText('除錯已開啟');
});
