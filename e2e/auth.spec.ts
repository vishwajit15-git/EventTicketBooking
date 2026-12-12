import { expect, test } from './fixtures/auth.fixture.js';
import { createE2ePrismaClient } from './helpers/e2e-db.js';

const BACKEND_API_URL = 'http://localhost:3100/api/v1';
const SESSION_TOKEN_KEY = 'event_booking_token';

test.describe('Registration journeys', () => {
  test('rejects invalid registration inputs client-side without calling backend', async ({
    page,
  }) => {
    await page.goto('/register');

    await page.getByLabel('Full Name').fill('   ');
    await page.getByLabel('Email').fill('not-an-email');
    await page.getByLabel('Password').fill('short');
    await page.getByRole('button', { name: 'Create Account' }).click();

    await expect(page.getByText('Name is required.')).toBeVisible();
    await expect(page.getByText('Please enter a valid email address.')).toBeVisible();
    await expect(page.getByText('Password must be at least 8 characters.')).toBeVisible();
    await expect(page).toHaveURL(/\/register$/);
  });

  test('registers a new USER, redirects to login, signs in, and rejects duplicate email', async ({
    page,
    runState,
  }) => {
    const registeredEmail = `${runState.emailPrefix}registered@eventbooking.test`;
    const registeredName = `E2E Registered ${runState.runId}`;
    const registeredPassword = 'ValidPassword123!';

    await page.goto('/register');
    await page.getByLabel('Full Name').fill(registeredName);
    await page.getByLabel('Email').fill(registeredEmail);
    await page.getByLabel('Password').fill(registeredPassword);
    await page.getByRole('button', { name: 'Create Account' }).click();

    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByText('Account created. Please sign in to continue.')).toBeVisible();
    await expect(page.getByLabel('Email')).toHaveValue(registeredEmail);

    await page.getByLabel('Password').fill(registeredPassword);
    await page.getByRole('button', { name: 'Sign In' }).click();

    await expect(page).toHaveURL(/\/events$/);
    await expect(page.getByText(`${registeredName} (USER)`)).toBeVisible();
    await expect(page.getByRole('link', { name: 'My Bookings' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Admin' })).toHaveCount(0);

    const storedToken = await page.evaluate(
      (key) => window.sessionStorage.getItem(key),
      SESSION_TOKEN_KEY,
    );
    expect(storedToken).toBeTruthy();

    const prisma = createE2ePrismaClient();
    try {
      const persistedUser = await prisma.user.findFirst({
        where: { email: registeredEmail },
      });
      expect(persistedUser).not.toBeNull();
      expect(persistedUser?.role).toBe('USER');
      expect(persistedUser?.passwordHash.startsWith('$argon2id$')).toBe(true);
    } finally {
      await prisma.$disconnect();
    }

    await page.getByRole('button', { name: 'Sign Out' }).click();
    await page.goto('/register');
    await page.getByLabel('Full Name').fill('Duplicate User');
    await page.getByLabel('Email').fill(registeredEmail.toUpperCase());
    await page.getByLabel('Password').fill(registeredPassword);
    await page.getByRole('button', { name: 'Create Account' }).click();

    await expect(page.getByText('Email is already registered.')).toBeVisible();
    await expect(page).toHaveURL(/\/register$/);
  });
});

test.describe('Login and session journeys', () => {
  test('validates missing login inputs and rejects invalid credentials', async ({
    page,
    runState,
  }) => {
    await page.goto('/login');

    await page.getByRole('button', { name: 'Sign In' }).click();
    await expect(page.getByText('Please enter a valid email address.')).toBeVisible();
    await expect(page.getByText('Password is required.')).toBeVisible();

    await page.getByLabel('Email').fill(runState.memberEmail);
    await page.getByLabel('Password').fill('WrongPassword123!');
    await page.getByRole('button', { name: 'Sign In' }).click();

    await expect(page.getByText('Invalid email or password.')).toBeVisible();
    await expect(page).toHaveURL(/\/login$/);
  });

  test('persists USER session across reload and clears session on logout', async ({
    page,
    runState,
  }) => {
    await page.goto('/login');
    await page.getByLabel('Email').fill(runState.memberEmail);
    await page.getByLabel('Password').fill(runState.memberPassword);
    await page.getByRole('button', { name: 'Sign In' }).click();

    await expect(page).toHaveURL(/\/events$/);
    await page.getByRole('link', { name: 'My Bookings' }).click();
    await expect(page).toHaveURL(/\/my-bookings$/);
    await expect(page.getByRole('heading', { name: 'My Bookings' })).toBeVisible();
    await expect(page.getByText(`${runState.memberName} (USER)`)).toBeVisible();

    await page.reload();
    await expect(page.getByRole('heading', { name: 'My Bookings' })).toBeVisible();
    await expect(page.getByText(`${runState.memberName} (USER)`)).toBeVisible();

    const tokenBeforeLogout = await page.evaluate(
      (key) => window.sessionStorage.getItem(key),
      SESSION_TOKEN_KEY,
    );
    expect(tokenBeforeLogout).toBeTruthy();

    await page.getByRole('button', { name: 'Sign Out' }).click();
    await expect(page.getByRole('link', { name: 'Sign In' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'My Bookings' })).toHaveCount(0);

    const tokenAfterLogout = await page.evaluate(
      (key) => window.sessionStorage.getItem(key),
      SESSION_TOKEN_KEY,
    );
    expect(tokenAfterLogout).toBeNull();

    await page.goto('/my-bookings');
    await expect(page).toHaveURL(/\/login$/);
  });
});

test.describe('Protected routes and authorization', () => {
  test('redirects unauthenticated visitor to login and returns to requested route after login', async ({
    page,
    runState,
  }) => {
    await page.goto('/my-bookings');
    await expect(page).toHaveURL(/\/login$/);

    await page.getByLabel('Email').fill(runState.memberEmail);
    await page.getByLabel('Password').fill(runState.memberPassword);
    await page.getByRole('button', { name: 'Sign In' }).click();

    await expect(page).toHaveURL(/\/my-bookings$/);
    await expect(page.getByRole('heading', { name: 'My Bookings' })).toBeVisible();
  });

  test('blocks USER from admin UI routes and enforces 401/403 on backend admin endpoints while allowing ADMIN', async ({
    userPage,
    adminPage,
    authTokens,
    playwright,
    runState,
  }) => {
    await userPage.goto('/admin/events');
    await expect(userPage.getByRole('heading', { name: 'Access Restricted' })).toBeVisible();
    await expect(
      userPage.getByText('Administrator privileges are required to view this page.'),
    ).toBeVisible();

    await adminPage.goto('/admin/events');
    await expect(adminPage.getByText(/\(ADMIN\)/)).toBeVisible();
    await expect(adminPage.getByRole('link', { name: 'Admin' })).toBeVisible();
    await expect(adminPage.getByRole('heading', { name: 'Access Restricted' })).toHaveCount(0);

    const api = await playwright.request.newContext();
    try {
      const unauthAdminRes = await api.get(`${BACKEND_API_URL}/admin/events`);
      expect(unauthAdminRes.status()).toBe(401);

      const userAdminGetRes = await api.get(`${BACKEND_API_URL}/admin/events`, {
        headers: { Authorization: `Bearer ${authTokens.userToken}` },
      });
      expect(userAdminGetRes.status()).toBe(403);

      const unauthorizedEventCode = `${runState.codePrefix}UNAUTH-CREATE`;
      const userAdminPostRes = await api.post(`${BACKEND_API_URL}/admin/events`, {
        headers: { Authorization: `Bearer ${authTokens.userToken}` },
        data: {
          eventCode: unauthorizedEventCode,
          name: 'Unauthorized Event',
          venue: 'Nowhere',
          category: 'Test',
          dateTime: '2030-01-01T10:00:00Z',
          ticketPrice: 100,
          availableSeats: 10,
        },
      });
      expect(userAdminPostRes.status()).toBe(403);

      const userMeRes = await api.get(`${BACKEND_API_URL}/auth/me`, {
        headers: { Authorization: `Bearer ${authTokens.userToken}` },
      });
      expect(userMeRes.status()).toBe(200);
      const userMeBody = (await userMeRes.json()) as {
        user: { role: string; passwordHash?: unknown };
      };
      expect(userMeBody.user.role).toBe('USER');
      expect(userMeBody.user.passwordHash).toBeUndefined();

      const adminGetRes = await api.get(`${BACKEND_API_URL}/admin/events`, {
        headers: { Authorization: `Bearer ${authTokens.adminToken}` },
      });
      expect(adminGetRes.status()).toBe(200);
      const adminGetBody = (await adminGetRes.json()) as {
        data: Array<{ eventCode: string }>;
      };
      expect(adminGetBody.data.some((event) => event.eventCode === unauthorizedEventCode)).toBe(
        false,
      );
    } finally {
      await api.dispose();
    }
  });
});
