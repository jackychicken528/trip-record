import { test, expect } from '@playwright/test';

async function chooseLanguage(page, option, selector = '#settings-language') {
  await page.locator(selector).click();
  await page.getByRole('option', { name: option, exact: true }).click();
}
async function register(page, settings = {}) {
  const response = await page.request.post('/api/trip-record/auth/register', { data: {
    email: `${crypto.randomUUID()}@language.test`, password: 'test-password',
  } });
  expect(response.ok()).toBeTruthy();
  if (Object.keys(settings).length) await page.request.post('/api/trip-record/TripSettings', { data: settings });
}

for (const width of [1440, 390]) {
  test(`switch all three languages, persist and keep trip data at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 });
    const errors = []; page.on('pageerror', error => errors.push(error.message));
    await page.goto('/');
    await expect(page.getByRole('heading', { name: '歡迎回來' })).toBeVisible();
    await chooseLanguage(page, 'English', '#auth-language');
    await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(page.getByRole('alert')).toHaveText('Enter your email address.');
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
    await register(page);
    await page.request.post('/api/trip-record/Trip', { data: {
      date: '2099-01-01', category: '航空', service_name: '設定',
      trip_name: '日本の旅', departure_station: '東京', arrival_station: '大阪',
      departure_country: 'JP', arrival_country: 'JP',
    } });
    await page.goto('/settings');
    await expect(page.getByRole('heading', { name: 'Settings', exact: true })).toBeVisible();
    await chooseLanguage(page, '日本語');
    await expect(page.locator('html')).toHaveAttribute('lang', 'ja');
    await expect(page.getByRole('heading', { name: '言語', exact: true })).toBeVisible();
    await expect.poll(async () => (await (await page.request.get('/api/trip-record/TripSettings')).json())[0]?.language).toBe('ja');
    await page.reload();
    await expect(page.locator('#settings-language')).toHaveText(/日本語/);
    expect(await page.locator('.app-page').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    await page.screenshot({ path: `/tmp/trip-record-language-ja-${width}.png` });
    await page.locator('a:visible').filter({ hasText: /^旅程$/ }).click();
    await expect(page.getByText('東京 → 大阪', { exact: true })).toBeVisible();
    const card = page.getByRole('button', { name: /東京 → 大阪/ });
    await expect(card).toContainText('航空');
    await expect(card).toContainText('設定');
    await card.click();
    await expect(page.getByLabel('旅程の詳細', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: '閉じる', exact: true }).last().click();
    await page.goto('/settings');
    await chooseLanguage(page, 'English');
    expect(await page.locator('.app-page').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    await page.screenshot({ path: `/tmp/trip-record-language-en-${width}.png` });
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'My trips', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: /東京 → 大阪/ })).toContainText('Flight');
    await page.getByRole('button', { name: 'Add trip', exact: true }).first().click();
    await page.getByRole('menuitem', { name: 'Manual entry' }).click();
    await expect(page.getByLabel('Trip name (for grouping)')).toBeVisible();
    await page.locator('button[form="trip-editor"]').click();
    await expect(page.getByText('Enter a date', { exact: true })).toBeVisible();
    await page.goto('/rail');
    await expect(page.getByRole('heading', { name: 'Transport search', exact: true })).toBeVisible();
    await expect(page.getByRole('combobox', { name: 'Departure station', exact: true })).toBeVisible();
    await page.goto('/dashboard');
    await expect(page.getByRole('heading', { name: 'Travel passport', exact: true })).toBeVisible();
    await page.goto('/settings');
    await chooseLanguage(page, '繁體中文');
    await expect(page.getByRole('heading', { name: '設定', exact: true })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', 'zh-Hant');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const trips = await (await page.request.get('/api/trip-record/Trip')).json();
    expect(trips[0].category).toBe('航空');
    expect(trips[0].service_name).toBe('設定');
    expect(trips[0].departure_station).toBe('東京');
    expect(errors).toEqual([]);
  });
}

test('saved account language loads on a new device and storage events update the UI', async ({ page }) => {
  await register(page, { language: 'ja' });
  await page.goto('/settings');
  await expect(page.getByRole('heading', { name: '言語', exact: true })).toBeVisible();
  await page.evaluate(() => {
    localStorage.setItem('trip-record-language', 'en');
    window.dispatchEvent(new StorageEvent('storage', { key: 'trip-record-language', newValue: 'en' }));
  });
  await expect(page.getByRole('heading', { name: 'Language', exact: true })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
});


test('English interface covers empty pages, dialogs and offline page', async ({ page }) => {
  await register(page, { language: 'en' });
  const chineseText = () => page.locator('body').innerText().then(text => text.match(/[\p{Script=Han}]+/gu) || []);
  for (const [route, heading] of [['/settings', 'Settings'], ['/', 'My trips'], ['/rail', 'Transport search'], ['/dashboard', 'Travel passport'], ['/missing-page', 'Page not found']]) {
    await page.goto(route);
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.getByRole('heading', { name: heading, exact: true })).toBeVisible();
    expect(await chineseText(), route).toEqual([]);
  }
  await page.goto('/');
  await page.getByRole('button', { name: 'More trip actions' }).click();
  await page.getByRole('menuitem', { name: 'CSV export / import' }).click();
  await expect(page.getByRole('heading', { name: 'CSV data', exact: true })).toBeVisible();
  expect(await chineseText()).toEqual([]);
  await page.goto('/offline.html');
  await expect(page.getByRole('heading', { name: 'Unable to connect' })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
});
