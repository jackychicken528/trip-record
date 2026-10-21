import { defineConfig } from '@playwright/test';
import { tmpdir } from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

export default defineConfig({
  testDir: './e2e',
  outputDir: '.cache/rail-playwright-results',
  fullyParallel: false,
  workers: 1,
  use: { baseURL: 'http://127.0.0.1:4175', browserName: 'chromium', serviceWorkers: 'block', trace: 'retain-on-failure' },
  webServer: {
    command: 'npm run preview -- --host 127.0.0.1 --port 4175',
    url: 'http://127.0.0.1:4175',
    env: { TRIP_RECORD_DATA_DIR: path.join(tmpdir(), `trip-record-rail-ui-${crypto.randomUUID()}`) },
    reuseExistingServer: false,
  },
});
