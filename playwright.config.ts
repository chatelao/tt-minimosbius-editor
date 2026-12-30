import { existsSync } from 'node:fs';
import { defineConfig } from '@playwright/test';

const systemChrome = process.env.PLAYWRIGHT_CHROME_PATH ?? '/usr/bin/google-chrome';
const executablePath = existsSync(systemChrome) ? systemChrome : undefined;

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 30_000,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  use: {
    baseURL: 'http://127.0.0.1:4173',
    headless: true,
    launchOptions: executablePath ? { executablePath } : undefined,
  },
  webServer: {
    command: 'npx vite preview --host 127.0.0.1 --port 4173',
    port: 4173,
    reuseExistingServer: !process.env.CI,
  },
});
