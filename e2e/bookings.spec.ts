import { randomBytes } from 'node:crypto';
import { Argon2PasswordHasher } from '../backend/src/shared/security/password-hasher.js';
import { expect, test } from './fixtures/auth.fixture.js';
import { createE2ePrismaClient } from './helpers/e2e-db.js';
import { readRunState } from './helpers/run-context.js';

const BACKEND_API_URL = 'http://localhost:3100/api/v1';
const SESSION_TOKEN_KEY = 'event_booking_token';
const ONE_DAY_MS = 24 * 60 * 60 * 1000;

test.describe('Booking and cancellation journeys', () => {
  const createdEventIds: string[] = [];

  let successEventId = '';
  let successEventCode = '';
  let successEventName = '';

  let invalidEventId = '';
  let invalidEventName = '';

  let cancelEventId = '';
  let cancelEventCode = '';
  let cancelEventName = '';

  let ownerEventId = '';
  let ownerEventName = '';

  let otherUserId = '';
  let otherUserToken = '';

  test.beforeAll(async ({ playwright }) => {
    const runState = readRunState();
    const prisma = createE2ePrismaClient();
    const passwordHasher = new Argon2PasswordHasher();
    const now = Date.now();

    successEventCode = `${runState.codePrefix}BOOK-SUCCESS`;
    successEventName = `E2E Bookable Success ${runState.runId}`;
    const invalidEventCode = `${runState.codePrefix}BOOK-INVALID`;
    invalidEventName = `E2E Bookable Invalid ${runState.runId}`;
    cancelEventCode = `${runState.codePrefix}BOOK-CANCEL`;
    cancelEventName = `E2E Bookable Cancel ${runState.runId}`;
    const ownerEventCode = `${runState.codePrefix}BOOK-OWNER`;
    ownerEventName = `E2E Bookable Owner ${runState.runId}`;

    const otherEmail = `${runState.emailPrefix}other@eventbooking.test`;
    const otherPassword = `E2eOther-${randomBytes(8).toString('hex')}!1`;

    try {
      const successEvent = await prisma.event.create({
        data: {
          eventCode: successEventCode,
          name: successEventName,
          description: 'Run-scoped event for successful booking E2E test.',
          venue: 'Symphony Hall',
          category: 'Music',
          dateTime: new Date(now + 12 * ONE_DAY_MS),
          ticketPrice: 500,
          totalCapacity: 20,
          availableSeats: 20,
        },
      });
      successEventId = successEvent.id;
      createdEventIds.push(successEvent.id);

      const invalidEvent = await prisma.event.create({
        data: {
          eventCode: invalidEventCode,
          name: invalidEventName,
          description: 'Run-scoped event for invalid booking E2E test.',
          venue: 'Studio Hall',
          category: 'Music',
          dateTime: new Date(now + 13 * ONE_DAY_MS),
          ticketPrice: 400,
          totalCapacity: 10,
          availableSeats: 10,
        },
      });
      invalidEventId = invalidEvent.id;
      createdEventIds.push(invalidEvent.id);

      const cancelEvent = await prisma.event.create({
        data: {
          eventCode: cancelEventCode,
          name: cancelEventName,
          description: 'Run-scoped event for cancellation E2E test.',
          venue: 'Chamber Hall',
          category: 'Theater',
          dateTime: new Date(now + 14 * ONE_DAY_MS),
          ticketPrice: 600,
          totalCapacity: 15,
          availableSeats: 15,
        },
      });
      cancelEventId = cancelEvent.id;
      createdEventIds.push(cancelEvent.id);

      const ownerEvent = await prisma.event.create({
        data: {
          eventCode: ownerEventCode,
          name: ownerEventName,
          description: 'Run-scoped event for ownership isolation E2E test.',
          venue: 'Private Salon',
          category: 'Lecture',
          dateTime: new Date(now + 15 * ONE_DAY_MS),
          ticketPrice: 700,
          totalCapacity: 12,
          availableSeats: 12,
        },
      });
      ownerEventId = ownerEvent.id;
      createdEventIds.push(ownerEvent.id);

      const otherUser = await prisma.user.create({
        data: {
          name: `E2E Other User ${runState.runId}`,
          email: otherEmail,
          passwordHash: await passwordHasher.hash(otherPassword),
          role: 'USER',
        },
      });
      otherUserId = otherUser.id;
    } finally {
      await prisma.$disconnect();
    }

    const api = await playwright.request.newContext();
    try {
      const loginRes = await api.post(`${BACKEND_API_URL}/auth/login`, {
        data: { email: otherEmail, password: otherPassword },
      });
      expect(loginRes.status()).toBe(200);
      const body = (await loginRes.json()) as { token: string };
      otherUserToken = body.token;
    } finally {
      await api.dispose();
    }
  });

  test.afterAll(async () => {
    if (createdEventIds.length === 0 && !otherUserId) {
      return;
    }

    const prisma = createE2ePrismaClient();
    try {
      await prisma.booking.deleteMany({
        where: {
          OR: [
            ...(createdEventIds.length > 0 ? [{ eventId: { in: createdEventIds } }] : []),
            ...(otherUserId ? [{ userId: otherUserId }] : []),
          ],
        },
      });

      if (createdEventIds.length > 0) {
        await prisma.event.deleteMany({
          where: { id: { in: createdEventIds } },
        });
      }

      if (otherUserId) {
        await prisma.user.deleteMany({
          where: { id: otherUserId, role: 'USER' },
        });
      }
    } finally {
      await prisma.$disconnect();
    }
  });

  test('books tickets, shows confirmation and My Bookings, decrements seats, and persists in PostgreSQL', async ({
    userPage,
  }) => {
    await userPage.goto(`/events/${successEventId}`);
    await expect(userPage.getByRole('heading', { name: successEventName })).toBeVisible();
    await expect(userPage.getByText('20 / 20 seats available')).toBeVisible();

    await userPage.getByLabel('Ticket Quantity').fill('2');
    await userPage.getByRole('button', { name: 'Review Booking' }).click();

    await expect(userPage.getByText('Booking Summary')).toBeVisible();
    await expect(userPage.getByText('2 × ₹500.00')).toBeVisible();
    await expect(userPage.getByText('₹1,000.00')).toBeVisible();

    await userPage.getByRole('button', { name: 'Confirm Booking' }).click();
    await expect(userPage).toHaveURL(/\/bookings\/[0-9a-f-]+\/confirmation$/);

    const confirmationUrl = userPage.url();
    const bookingId = confirmationUrl.split('/').at(-2) ?? '';
    expect(bookingId).toMatch(/^[0-9a-f-]+$/);

    await expect(userPage.getByText('Booking Confirmation')).toBeVisible();
    await expect(userPage.getByText('CONFIRMED', { exact: true })).toBeVisible();
    await expect(userPage.getByRole('heading', { name: successEventName })).toBeVisible();
    await expect(userPage.getByText('₹500.00')).toBeVisible();
    await expect(userPage.getByText('₹1,000.00')).toBeVisible();

    await userPage.goto(`/events/${successEventId}`);
    await expect(userPage.getByText('18 / 20 seats available')).toBeVisible();

    await userPage.goto('/my-bookings');
    const bookingCard = userPage.locator('article', { hasText: successEventCode });
    await expect(bookingCard).toBeVisible();
    await expect(bookingCard.getByText('CONFIRMED', { exact: true })).toBeVisible();
    await expect(bookingCard.getByText('2 × ₹500.00')).toBeVisible();
    await expect(bookingCard.getByText('₹1,000.00')).toBeVisible();

    const prisma = createE2ePrismaClient();
    try {
      const persistedBooking = await prisma.booking.findUnique({ where: { id: bookingId } });
      expect(persistedBooking).not.toBeNull();
      expect(persistedBooking?.quantity).toBe(2);
      expect(persistedBooking?.status).toBe('CONFIRMED');
      expect(persistedBooking?.ticketPriceAtBooking.toNumber()).toBe(500);
      expect(persistedBooking?.totalPrice.toNumber()).toBe(1000);

      const updatedEvent = await prisma.event.findUnique({ where: { id: successEventId } });
      expect(updatedEvent?.availableSeats).toBe(18);
    } finally {
      await prisma.$disconnect();
    }
  });

  test('rejects invalid quantities and sold-out events without mutating seats or creating bookings', async ({
    userPage,
    authTokens,
    playwright,
    runState,
  }) => {
    const soldOutId = runState.baselineEvents.soldOutEventId ?? '';
    const prisma = createE2ePrismaClient();
    let initialSeats = 0;
    let initialBookingCount = 0;
    let soldOutSeatsBefore = 0;
    let soldOutBookingCountBefore = 0;

    try {
      const eventBefore = await prisma.event.findUnique({ where: { id: invalidEventId } });
      initialSeats = eventBefore?.availableSeats ?? 0;
      initialBookingCount = await prisma.booking.count({ where: { eventId: invalidEventId } });

      const soldOutBefore = await prisma.event.findUnique({ where: { id: soldOutId } });
      soldOutSeatsBefore = soldOutBefore?.availableSeats ?? 0;
      soldOutBookingCountBefore = await prisma.booking.count({ where: { eventId: soldOutId } });
    } finally {
      await prisma.$disconnect();
    }

    expect(initialSeats).toBe(10);
    expect(soldOutSeatsBefore).toBe(0);

    await userPage.goto(`/events/${invalidEventId}`);
    await expect(userPage.getByRole('heading', { name: invalidEventName })).toBeVisible();

    const invalidCases = [
      { qty: '0', expectedError: 'Ticket quantity must be at least 1.' },
      { qty: '-1', expectedError: 'Enter a whole number of tickets between 1 and 10.' },
      { qty: '1.5', expectedError: 'Enter a whole number of tickets between 1 and 10.' },
      { qty: '11', expectedError: 'Only 10 seats are available for booking.' },
    ];

    for (const testCase of invalidCases) {
      await userPage.getByLabel('Ticket Quantity').fill(testCase.qty);
      await userPage.getByRole('button', { name: 'Review Booking' }).click();
      await expect(userPage.getByText(testCase.expectedError)).toBeVisible();
      await expect(userPage.getByText('Booking Summary')).toHaveCount(0);
    }

    const api = await playwright.request.newContext();
    try {
      const zeroRes = await api.post(`${BACKEND_API_URL}/bookings`, {
        headers: { Authorization: `Bearer ${authTokens.userToken}` },
        data: { eventId: invalidEventId, quantity: 0 },
      });
      expect(zeroRes.status()).toBe(400);

      const excessRes = await api.post(`${BACKEND_API_URL}/bookings`, {
        headers: { Authorization: `Bearer ${authTokens.userToken}` },
        data: { eventId: invalidEventId, quantity: initialSeats + 10 },
      });
      expect(excessRes.status()).toBe(409);
      const excessBody = (await excessRes.json()) as { error: { code: string } };
      expect(excessBody.error.code).toBe('INSUFFICIENT_SEATS');

      await userPage.goto(`/events/${soldOutId}`);
      await expect(userPage.getByText('This event is currently sold out.')).toBeVisible();
      await expect(userPage.getByRole('button', { name: 'Review Booking' })).toHaveCount(0);

      const soldOutRes = await api.post(`${BACKEND_API_URL}/bookings`, {
        headers: { Authorization: `Bearer ${authTokens.userToken}` },
        data: { eventId: soldOutId, quantity: 1 },
      });
      expect(soldOutRes.status()).toBe(409);
      const soldOutBody = (await soldOutRes.json()) as { error: { code: string } };
      expect(soldOutBody.error.code).toBe('INSUFFICIENT_SEATS');
    } finally {
      await api.dispose();
    }

    const prismaAfter = createE2ePrismaClient();
    try {
      const eventAfter = await prismaAfter.event.findUnique({ where: { id: invalidEventId } });
      const bookingCountAfter = await prismaAfter.booking.count({
        where: { eventId: invalidEventId },
      });
      expect(eventAfter?.availableSeats).toBe(initialSeats);
      expect(bookingCountAfter).toBe(initialBookingCount);

      const soldOutAfter = await prismaAfter.event.findUnique({ where: { id: soldOutId } });
      const soldOutBookingCountAfter = await prismaAfter.booking.count({
        where: { eventId: soldOutId },
      });
      expect(soldOutAfter?.availableSeats).toBe(soldOutSeatsBefore);
      expect(soldOutBookingCountAfter).toBe(soldOutBookingCountBefore);
    } finally {
      await prismaAfter.$disconnect();
    }
  });

  test('cancels an upcoming booking in UI, restores seats once, and rejects repeated cancellation', async ({
    userPage,
    authTokens,
    playwright,
  }) => {
    await userPage.goto(`/events/${cancelEventId}`);
    await expect(userPage.getByRole('heading', { name: cancelEventName })).toBeVisible();
    await userPage.getByLabel('Ticket Quantity').fill('3');
    await userPage.getByRole('button', { name: 'Review Booking' }).click();
    await userPage.getByRole('button', { name: 'Confirm Booking' }).click();
    await expect(userPage).toHaveURL(/\/bookings\/[0-9a-f-]+\/confirmation$/);

    const bookingId = userPage.url().split('/').at(-2) ?? '';

    await userPage.goto('/my-bookings');
    const bookingCard = userPage.locator('article', { hasText: cancelEventCode });
    await expect(bookingCard).toBeVisible();
    await bookingCard.getByRole('button', { name: 'Cancel Booking' }).click();
    await bookingCard.getByRole('button', { name: 'Confirm Cancellation' }).click();

    await expect(userPage.getByText('Booking cancelled and seats released.')).toBeVisible();
    await expect(bookingCard.getByText('CANCELLED', { exact: true })).toBeVisible();
    await expect(bookingCard.getByRole('button', { name: 'Cancel Booking' })).toHaveCount(0);

    await userPage.goto(`/events/${cancelEventId}`);
    await expect(userPage.getByText('15 / 15 seats available')).toBeVisible();

    const prisma = createE2ePrismaClient();
    try {
      const cancelledBooking = await prisma.booking.findUnique({ where: { id: bookingId } });
      expect(cancelledBooking).not.toBeNull();
      expect(cancelledBooking?.quantity).toBe(3);
      expect(cancelledBooking?.status).toBe('CANCELLED');
      expect(cancelledBooking?.cancelledAt).not.toBeNull();

      const restoredEvent = await prisma.event.findUnique({ where: { id: cancelEventId } });
      expect(restoredEvent?.availableSeats).toBe(15);
    } finally {
      await prisma.$disconnect();
    }

    const api = await playwright.request.newContext();
    try {
      const repeatRes = await api.post(`${BACKEND_API_URL}/bookings/${bookingId}/cancel`, {
        headers: { Authorization: `Bearer ${authTokens.userToken}` },
      });
      expect(repeatRes.status()).toBe(409);
      const repeatBody = (await repeatRes.json()) as { error: { code: string } };
      expect(repeatBody.error.code).toBe('BOOKING_ALREADY_CANCELLED');
    } finally {
      await api.dispose();
    }

    const prismaAfterRepeat = createE2ePrismaClient();
    try {
      const eventAfterRepeat = await prismaAfterRepeat.event.findUnique({
        where: { id: cancelEventId },
      });
      expect(eventAfterRepeat?.availableSeats).toBe(15);

      const bookingAfterRepeat = await prismaAfterRepeat.booking.findUnique({
        where: { id: bookingId },
      });
      expect(bookingAfterRepeat?.status).toBe('CANCELLED');
      expect(bookingAfterRepeat?.cancelledAt).not.toBeNull();
    } finally {
      await prismaAfterRepeat.$disconnect();
    }
  });

  test('prevents another USER from viewing or cancelling another user booking', async ({
    browser,
    authTokens,
    playwright,
  }) => {
    const api = await playwright.request.newContext();
    let ownerBookingId = '';
    try {
      const createRes = await api.post(`${BACKEND_API_URL}/bookings`, {
        headers: { Authorization: `Bearer ${authTokens.userToken}` },
        data: { eventId: ownerEventId, quantity: 1 },
      });
      expect(createRes.status()).toBe(201);
      const createdBody = (await createRes.json()) as { data: { id: string } };
      ownerBookingId = createdBody.data.id;

      const otherGetRes = await api.get(`${BACKEND_API_URL}/bookings/${ownerBookingId}`, {
        headers: { Authorization: `Bearer ${otherUserToken}` },
      });
      expect(otherGetRes.status()).toBe(403);

      const otherCancelRes = await api.post(
        `${BACKEND_API_URL}/bookings/${ownerBookingId}/cancel`,
        {
          headers: { Authorization: `Bearer ${otherUserToken}` },
        },
      );
      expect(otherCancelRes.status()).toBe(403);
    } finally {
      await api.dispose();
    }

    const otherContext = await browser.newContext();
    try {
      const otherPage = await otherContext.newPage();
      await otherPage.addInitScript(
        ({ key, value }) => {
          window.sessionStorage.setItem(key, value);
        },
        { key: SESSION_TOKEN_KEY, value: otherUserToken },
      );

      await otherPage.goto(`/bookings/${ownerBookingId}/confirmation`);
      await expect(otherPage.getByText('Booking Confirmation')).toHaveCount(0);
      await expect(otherPage.getByText('Booking Total')).toHaveCount(0);
      await expect(otherPage.getByText(ownerEventName)).toHaveCount(0);
      await expect(otherPage.getByRole('button', { name: 'Retry' })).toBeVisible();
    } finally {
      await otherContext.close();
    }

    const prisma = createE2ePrismaClient();
    try {
      const untouchedBooking = await prisma.booking.findUnique({ where: { id: ownerBookingId } });
      expect(untouchedBooking?.status).toBe('CONFIRMED');
      expect(untouchedBooking?.cancelledAt).toBeNull();

      const ownerEvent = await prisma.event.findUnique({ where: { id: ownerEventId } });
      expect(ownerEvent?.availableSeats).toBe(11);
    } finally {
      await prisma.$disconnect();
    }
  });

  test('blocks booking for past events in UI and backend', async ({
    userPage,
    authTokens,
    playwright,
    runState,
  }) => {
    const pastEventId = runState.baselineEvents.pastEventId ?? '';

    await userPage.goto(`/events/${pastEventId}`);
    await expect(
      userPage.getByText('Booking is closed because this event has already started.'),
    ).toBeVisible();
    await expect(userPage.getByRole('button', { name: 'Review Booking' })).toHaveCount(0);

    const api = await playwright.request.newContext();
    try {
      const res = await api.post(`${BACKEND_API_URL}/bookings`, {
        headers: { Authorization: `Bearer ${authTokens.userToken}` },
        data: { eventId: pastEventId, quantity: 1 },
      });
      expect(res.status()).toBe(409);
      const body = (await res.json()) as { error: { code: string } };
      expect(body.error.code).toBe('EVENT_ALREADY_STARTED');
    } finally {
      await api.dispose();
    }
  });
});
