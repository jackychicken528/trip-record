import { test, expect } from '@playwright/test';

async function register(page) {
  const response = await page.request.post('/api/trip-record/auth/register', { data: {
    email: `${crypto.randomUUID()}@settings.test`, password: 'test-password',
  } });
  expect(response.ok()).toBeTruthy();
}
const savedSettings = async page => (await (await page.request.get('/api/trip-record/TripSettings')).json())[0] || {};

test('default map style is saved and applied each time Home opens', async ({ page }) => {
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  await page.goto('/');
  await register(page);
  await page.goto('/settings');
  await page.locator('#map-style').click();
  await page.getByRole('option', { name: '衛星', exact: true }).click();
  await expect.poll(async () => (await savedSettings(page)).default_map_style).toBe('satellite');
  await page.goto('/');
  await expect.poll(async () => page.locator('img.leaflet-tile').first().getAttribute('src')).toContain('arcgisonline');
  // The map picker is temporary; reopening the site restores the saved default.
  await page.getByRole('button', { name: '選擇地圖樣式' }).click();
  await page.getByRole('menuitem', { name: '簡約' }).click();
  await expect.poll(async () => page.locator('img.leaflet-tile').first().getAttribute('src')).not.toContain('arcgisonline');
  await page.reload();
  await expect.poll(async () => page.locator('img.leaflet-tile').first().getAttribute('src')).toContain('arcgisonline');
  expect(errors).toEqual([]);
});

for (const width of [1440, 390]) {
  test(`RTT refresh timeline can be dragged and adjusted by keyboard at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 });
    const errors = []; page.on('pageerror', error => errors.push(error.message));
    await page.goto('/');
    await register(page);
    await page.goto('/settings');
    const timeline = page.getByRole('group', { name: 'RTT 更新頻率時間線' });
    await timeline.scrollIntoViewIfNeeded();
    await expect(timeline).toBeVisible();
    const segment = page.getByRole('slider', { name: '出發前 120 分至出發前 10 分的更新間隔' });
    await expect(segment).toHaveAttribute('aria-valuenow', '10');

    // Drag the line to the top of the chart: the most frequent interval.
    const box = await segment.boundingBox();
    const chart = await timeline.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2, chart.y + 10, { steps: 6 });
    await page.mouse.up();
    await expect(segment).toHaveAttribute('aria-valuenow', '1');
    await segment.press('ArrowDown');
    await expect(segment).toHaveAttribute('aria-valuenow', '2');

    const handle = page.getByRole('slider', { name: '更新頻率分界點' }).first();
    await handle.focus();
    await handle.press('ArrowRight');
    await expect(handle).toHaveAttribute('aria-valuenow', '-115');
    await expect.poll(async () => (await savedSettings(page)).rtt_refresh_profile)
      .toEqual({ departure_breaks: [-115, -10], departure_intervals: [120, 2, 1], arrival_breaks: [-10], arrival_intervals: [10, 1] });
    await page.getByRole('button', { name: '恢復預設' }).click();
    await expect.poll(async () => (await savedSettings(page)).rtt_refresh_profile?.departure_intervals).toEqual([120, 10, 1]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    expect(errors).toEqual([]);
  });
}
