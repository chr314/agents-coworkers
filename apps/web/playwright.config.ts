import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineConfig, devices } from '@playwright/test';

const port = Number(process.env.E2E_PORT ?? 38_965);
const dataDir = process.env.E2E_DATA_DIR ?? mkdtempSync(join(tmpdir(), 'acw-e2e-'));
process.env.E2E_DATA_DIR = dataDir;

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: false,
  workers: 1,
  // The tests are one story on one server, so a second try would start on what the first left behind.
  retries: 0,
  // CI draws the office without a graphics card, on few cores: a page can take many seconds to load.
  timeout: 120_000,
  expect: { timeout: 20_000 },
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1280, height: 720 },
        launchOptions: {
          // A Chrome already on the machine, where Playwright's own is not installed.
          executablePath: process.env.E2E_CHROME || undefined,
          args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
        },
      },
    },
  ],
  webServer: {
    command: 'bun ../server/src/index.ts',
    url: `http://127.0.0.1:${port}/healthz`,
    reuseExistingServer: false,
    timeout: 30_000,
    env: {
      PORT: String(port),
      DATA_DIR: dataDir,
      // Built pages from somewhere other than dist/ when that must be left alone.
      WEB_DIST: process.env.E2E_WEB_DIST ?? join(import.meta.dirname, 'dist'),
      // The reporter's variables, if the shell has them, must not point tests at a real office.
      AGENTS_COWORKERS_URL: '',
      AGENTS_COWORKERS_TOKEN: '',
    },
  },
});
