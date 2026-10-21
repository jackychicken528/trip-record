import { test, expect } from '@playwright/test';

test.use({ viewport: { width: 430, height: 932 }, isMobile: true, hasTouch: true });

async function setSafeArea(page, insets) {
  const session = await page.context().newCDPSession(page);
  await session.send('Emulation.setSafeAreaInsetsOverride', { insets });
  return session;
}

async function openTrips(page) {
  const session = await setSafeArea(page, { top: 59, bottom: 34, left: 0, right: 0 });
  await page.emulateMedia({ colorScheme: 'light' });
  const response = await page.request.post('/api/trip-record/auth/register', {
    data: { email: `${crypto.randomUUID()}@mobile-layout.test`, password: 'test-password' },
  });
  expect(response.ok()).toBeTruthy();
  await page.goto('/');
  await expect(page.getByRole('heading', { name: '我的行程', exact: true })).toBeVisible();
  return session;
}

async function expectPanelInsideShell(page) {
  await expect.poll(async () => {
    const shell = await page.locator('#main-content').boundingBox();
    const panel = await page.getByRole('region', { name: '行程列表', exact: true }).boundingBox();
    return Math.round(panel.y - shell.y);
  }).toBe(12);
  const shell = await page.locator('#main-content').boundingBox();
  const heading = await page.getByRole('heading', { name: '我的行程', exact: true }).boundingBox();
  expect(heading.y).toBeGreaterThan(shell.y);
  const mapControls = await page.getByLabel('地圖控制', { exact: true }).boundingBox();
  expect(heading.y).toBeGreaterThanOrEqual(mapControls.y + mapControls.height);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(430);
}

test('expanded and dragged trip panels stay inside the safe area as its size changes', async ({ page }) => {
  const session = await openTrips(page);
  await expect(page.locator('#main-content')).toHaveCSS('top', '59px');
  const handle = page.getByRole('button', { name: '拖曳或點按調整行程列表高度' });
  await handle.click();
  await expect(handle).toHaveAttribute('aria-expanded', 'true');
  await expectPanelInsideShell(page);
  await page.screenshot({ path: '/tmp/trip-record-ios-safe-area.png' });

  // Safe-area changes need not dispatch a window resize event.
  await session.send('Emulation.setSafeAreaInsetsOverride', {
    insets: { top: 20, bottom: 0, left: 0, right: 0 },
  });
  await expectPanelInsideShell(page);
  await page.setViewportSize({ width: 430, height: 667 });
  await expectPanelInsideShell(page);

  await handle.click();
  await expect.poll(async () => {
    const shell = await page.locator('#main-content').boundingBox();
    const panel = await page.getByRole('region', { name: '行程列表', exact: true }).boundingBox();
    return Math.round(panel.height - Math.round(shell.height * 0.52));
  }).toBe(0);
  const bounds = await handle.boundingBox();
  await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
  await page.mouse.down();
  await page.mouse.move(bounds.x + bounds.width / 2, 0, { steps: 8 });
  await expectPanelInsideShell(page);
  await page.mouse.up();
  await expectPanelInsideShell(page);
});

test('full-screen task headers and close buttons stay below the status bar', async ({ page }) => {
  await openTrips(page);
  await page.getByRole('button', { name: '新增行程', exact: true }).first().click();
  await page.getByRole('menuitem', { name: '從文字匯入' }).click();
  const dialog = page.getByRole('dialog', { name: '文字匯入' });
  await expect(dialog).toBeVisible();
  await expect.poll(async () => Math.round((await dialog.boundingBox()).y)).toBe(59);
  const close = dialog.getByRole('button', { name: '關閉', exact: true });
  expect((await close.boundingBox()).y).toBeGreaterThanOrEqual(59);
  await close.click();
  await expect(dialog).toBeHidden();
});
