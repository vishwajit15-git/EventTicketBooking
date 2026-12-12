import { test as base, type Page } from '@playwright/test';
import { loadAndValidateE2eConfig } from '../helpers/e2e-env.js';
import { readRunState, type E2eRunState } from '../helpers/run-context.js';

const BACKEND_API_URL = 'http://localhost:3100/api/v1';
const SESSION_TOKEN_KEY = 'event_booking_token';

export interface AuthTokens {
  userToken: string;
  adminToken: string;
}

interface LoginResponseBody {
  token: string;
}

async function loginViaApi(
  request: {
    post: (
      url: string,
      options: { data: unknown },
    ) => Promise<{ ok: () => boolean; status: () => number; json: () => Promise<unknown> }>;
  },
  email: string,
  password: string,
): Promise<string> {
  const response = await request.post(`${BACKEND_API_URL}/auth/login`, {
    data: { email, password },
  });

  if (!response.ok()) {
    throw new Error(
      `E2E fixture login failed for "${email}" with status ${String(response.status())}.`,
    );
  }

  const body = (await response.json()) as LoginResponseBody;
  if (!body.token) {
    throw new Error(`E2E fixture login response for "${email}" did not include a token.`);
  }
  return body.token;
}

async function attachSessionToken(page: Page, token: string): Promise<void> {
  await page.addInitScript(
    ({ key, value }) => {
      window.sessionStorage.setItem(key, value);
    },
    { key: SESSION_TOKEN_KEY, value: token },
  );
}

export const test = base.extend<
  { runState: E2eRunState; userPage: Page; adminPage: Page },
  { authTokens: AuthTokens }
>({
  // eslint-disable-next-line no-empty-pattern
  runState: async ({}, use) => {
    await use(readRunState());
  },

  authTokens: [
    async ({ playwright }, use) => {
      const config = loadAndValidateE2eConfig();
      const runState = readRunState();
      const apiContext = await playwright.request.newContext();
      try {
        const userToken = await loginViaApi(
          apiContext,
          runState.memberEmail,
          runState.memberPassword,
        );
        const adminToken = await loginViaApi(apiContext, config.adminEmail, config.adminPassword);
        await use({ userToken, adminToken });
      } finally {
        await apiContext.dispose();
      }
    },
    { scope: 'worker' },
  ],

  userPage: async ({ browser, authTokens }, use) => {
    const context = await browser.newContext();
    const page = await context.newPage();
    await attachSessionToken(page, authTokens.userToken);
    try {
      await use(page);
    } finally {
      await context.close();
    }
  },

  adminPage: async ({ browser, authTokens }, use) => {
    const context = await browser.newContext();
    const page = await context.newPage();
    await attachSessionToken(page, authTokens.adminToken);
    try {
      await use(page);
    } finally {
      await context.close();
    }
  },
});

export { expect } from '@playwright/test';
