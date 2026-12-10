import { defineConfig, devices } from '@playwright/test';
import { fileURLToPath } from 'node:url';

const bundled = process.env.E2E_BROWSER === 'bundled';

const port = Number(process.env.E2E_PORT ?? 4173);
const origin = `http://127.0.0.1:${port}`;
if (bundled) process.env.PLAYWRIGHT_BROWSERS_PATH ??= fileURLToPath(new URL('./.pw-browsers',import.meta.url));

export default defineConfig({
  testDir: 'e2e',
  use: {
    ...devices['Desktop Chrome'],
    baseURL: origin,

    ...(bundled ? {
      browserName:'chromium',
      launchOptions:process.platform === 'darwin' ? {args:['--single-process','--in-process-gpu']} : {},
    } : {channel:'chrome'}),
    headless: true,
  },
  webServer: {
    command: `npm run build && npm run preview -- --port ${port}`,
    url: origin,
    reuseExistingServer: process.env.E2E_REUSE === '1',
    timeout: 120_000,
  },
});
