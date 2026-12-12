import { defineConfig, devices } from '@playwright/test';
import { ensureE2eRunId, loadAndValidateE2eConfig } from './e2e/helpers/e2e-env.js';

const e2eConfig = loadAndValidateE2eConfig();
ensureE2eRunId();

const BACKEND_PORT = 3100;
const FRONTEND_PORT = 4173;
const BACKEND_URL = `http://localhost:${String(BACKEND_PORT)}`;
const FRONTEND_URL = `http://localhost:${String(FRONTEND_PORT)}`;

export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.spec.ts',
  globalSetup: './e2e/global-setup.ts',
  globalTeardown: './e2e/global-teardown.ts',
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list']],
  use: {
    baseURL: FRONTEND_URL,
    trace: 'on-first-retry',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  webServer: [
    {
      command: 'npm --workspace=backend run dev',
      url: `${BACKEND_URL}/api/v1/health`,
      reuseExistingServer: false,
      timeout: 30_000,
      env: {
        NODE_ENV: 'test',
        PORT: String(BACKEND_PORT),
        DATABASE_URL: e2eConfig.databaseUrl,
        JWT_SECRET: e2eConfig.jwtSecret,
        CORS_ORIGIN: FRONTEND_URL,
        DOTENV_CONFIG_PATH: e2eConfig.envFilePath,
      },
    },
    {
      command: `npm --workspace=frontend run dev -- --port ${String(FRONTEND_PORT)} --strictPort`,
      url: FRONTEND_URL,
      reuseExistingServer: false,
      timeout: 30_000,
      env: {
        VITE_API_BASE_URL: `${BACKEND_URL}/api/v1`,
      },
    },
  ],
});
