import { Prisma } from '../src/generated/prisma/client.js';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { AuthService } from '../src/modules/auth/auth.service.js';
import { BookingService } from '../src/modules/bookings/booking.service.js';
import { PrismaBookingRepository } from '../src/modules/bookings/prisma-booking.repository.js';
import { EventService } from '../src/modules/events/event.service.js';
import { PrismaEventRepository } from '../src/modules/events/prisma-event.repository.js';
import { PrismaUserRepository } from '../src/modules/users/prisma-user.repository.js';
import type { Clock } from '../src/shared/clock/clock.js';
import { createAuthenticateMiddleware } from '../src/shared/middleware/authenticate.js';
import {
  createLoginRateLimiter,
  createRegisterRateLimiter,
} from '../src/shared/middleware/rate-limit.js';
import { Argon2PasswordHasher } from '../src/shared/security/password-hasher.js';
import { JwtTokenService } from '../src/shared/security/token-service.js';
import { createTestPrismaClient, resetTestDatabase } from './helpers/test-db.js';

const TEST_TOKEN_CONFIG = {
  secret: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
  expiresIn: '1h',
  issuer: 'event-ticket-booking-api',
  audience: 'event-ticket-booking-client',
} as const;

describe('Bookings HTTP API (Express + PostgreSQL Integration)', () => {
  const prisma = createTestPrismaClient();
  let currentTime = new Date('2027-01-01T12:00:00.000Z');
  const clock: Clock = {
    now: () => new Date(currentTime),
  };

  const userRepository = new PrismaUserRepository(prisma);
  const eventRepository = new PrismaEventRepository(prisma);
  const bookingRepository = new PrismaBookingRepository(prisma, clock);
  const passwordHasher = new Argon2PasswordHasher();
  const tokenService = new JwtTokenService(TEST_TOKEN_CONFIG);
  const authService = new AuthService({ userRepository, passwordHasher, tokenService });
  const authenticate = createAuthenticateMiddleware({ tokenService, userRepository });

  const eventService = new EventService({ eventRepository, clock });
  const bookingService = new BookingService({ bookingRepository, clock });

  const app = createApp({
    corsOrigins: ['http://localhost:5173'],
    checkDbHealth: () => Promise.resolve(true),
    authService,
    loginRateLimiter: createLoginRateLimiter({ skip: () => true }),
    registerRateLimiter: createRegisterRateLimiter({ skip: () => true }),
    authenticate,
    eventService,
    bookingService,
  });

  beforeAll(async () => {
    await prisma.$connect();
  });

  beforeEach(async () => {
    currentTime = new Date('2027-01-01T12:00:00.000Z');
    await resetTestDatabase(prisma);
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  async function seedUserAndToken(email: string, role: 'USER' | 'ADMIN' = 'USER') {
    const passwordHash = await passwordHasher.hash('Password123!');
    const user = await prisma.user.create({
      data: { name: `${role} User`, email, passwordHash, role },
    });

    const loginRes = await request(app).post('/api/v1/auth/login').send({
      email,
      password: 'Password123!',
    });

    return {
      userId: user.id,
      token: loginRes.body.token as string,
    };
  }

  async function seedEvent(overrides: Partial<Prisma.EventCreateInput> = {}) {
    return prisma.event.create({
      data: {
        eventCode: `EVT-${Math.random().toString(36).slice(2, 8).toUpperCase()}`,
        name: 'Jazz Night',
        venue: 'Blue Note',
        category: 'Music',
        dateTime: new Date('2027-06-01T19:00:00.000Z'),
        ticketPrice: new Prisma.Decimal('50.00'),
        totalCapacity: 10,
        availableSeats: 10,
        ...overrides,
      },
    });
  }

  it('requires authentication (401) on all four booking endpoints', async () => {
    const fakeId = '11111111-1111-4111-8111-111111111111';

    const responses = await Promise.all([
      request(app).post('/api/v1/bookings').send({ eventId: fakeId, quantity: 1 }),
      request(app).get('/api/v1/bookings'),
      request(app).get(`/api/v1/bookings/${fakeId}`),
      request(app).post(`/api/v1/bookings/${fakeId}/cancel`),
    ]);

    for (const res of responses) {
      expect(res.status).toBe(401);
    }
  });

  it('creates multiple separate bookings, enforces validation/conflicts, and returns { data } envelopes', async () => {
    const { userId, token } = await seedUserAndToken('buyer@example.com', 'USER');
    const event = await seedEvent({
      ticketPrice: new Prisma.Decimal('45.50'),
      totalCapacity: 10,
      availableSeats: 10,
    });

    // First booking -> 201
    const firstRes = await request(app)
      .post('/api/v1/bookings')
      .set('Authorization', `Bearer ${token}`)
      .send({ eventId: event.id, quantity: 2 });

    expect(firstRes.status).toBe(201);
    expect(firstRes.body.data).toMatchObject({
      userId,
      eventId: event.id,
      quantity: 2,
      ticketPriceAtBooking: 45.5,
      totalPrice: 91,
      status: 'CONFIRMED',
      cancelledAt: null,
      canCancel: true,
      event: {
        id: event.id,
        eventCode: event.eventCode,
        name: 'Jazz Night',
        venue: 'Blue Note',
        category: 'Music',
      },
    });

    // Second booking by same user for same event is allowed
    const secondRes = await request(app)
      .post('/api/v1/bookings')
      .set('Authorization', `Bearer ${token}`)
      .send({ eventId: event.id, quantity: 3 });

    expect(secondRes.status).toBe(201);

    // Insufficient seats -> 409 INSUFFICIENT_SEATS
    const tooManyRes = await request(app)
      .post('/api/v1/bookings')
      .set('Authorization', `Bearer ${token}`)
      .send({ eventId: event.id, quantity: 6 });

    expect(tooManyRes.status).toBe(409);
    expect(tooManyRes.body.error.code).toBe('INSUFFICIENT_SEATS');

    // Validation errors -> 400
    const badQtyRes = await request(app)
      .post('/api/v1/bookings')
      .set('Authorization', `Bearer ${token}`)
      .send({ eventId: event.id, quantity: 0 });
    expect(badQtyRes.status).toBe(400);
    expect(badQtyRes.body.error.code).toBe('VALIDATION_ERROR');

    // Missing event -> 404
    const missingEventRes = await request(app)
      .post('/api/v1/bookings')
      .set('Authorization', `Bearer ${token}`)
      .send({ eventId: '11111111-1111-4111-8111-111111111111', quantity: 1 });
    expect(missingEventRes.status).toBe(404);

    // Started event -> 409 EVENT_ALREADY_STARTED
    const startedEvent = await seedEvent({
      dateTime: new Date('2027-01-01T12:00:00.000Z'),
    });
    const startedRes = await request(app)
      .post('/api/v1/bookings')
      .set('Authorization', `Bearer ${token}`)
      .send({ eventId: startedEvent.id, quantity: 1 });
    expect(startedRes.status).toBe(409);
    expect(startedRes.body.error.code).toBe('EVENT_ALREADY_STARTED');

    // Excessive booking total (> 99,999,999.99) -> 409 BOOKING_TOTAL_EXCEEDED
    const priceyEvent = await seedEvent({
      ticketPrice: new Prisma.Decimal('10000000.00'),
      totalCapacity: 50,
      availableSeats: 50,
    });
    const overflowRes = await request(app)
      .post('/api/v1/bookings')
      .set('Authorization', `Bearer ${token}`)
      .send({ eventId: priceyEvent.id, quantity: 10 });
    expect(overflowRes.status).toBe(409);
    expect(overflowRes.body.error.code).toBe('BOOKING_TOTAL_EXCEEDED');
  });

  it('scopes GET /api/v1/bookings to currentUser, paginates, and enforces owner-only GET /:id & cancel (including against ADMIN)', async () => {
    const { token: userAToken } = await seedUserAndToken('usera@example.com', 'USER');
    const { token: userBToken } = await seedUserAndToken('userb@example.com', 'USER');
    const { token: adminToken } = await seedUserAndToken('admin@example.com', 'ADMIN');

    const event = await seedEvent({ totalCapacity: 20, availableSeats: 20 });

    const createA1 = await request(app)
      .post('/api/v1/bookings')
      .set('Authorization', `Bearer ${userAToken}`)
      .send({ eventId: event.id, quantity: 2 });
    const bookingA1Id = createA1.body.data.id as string;

    await request(app)
      .post('/api/v1/bookings')
      .set('Authorization', `Bearer ${userBToken}`)
      .send({ eventId: event.id, quantity: 1 });

    // ADMIN can book their own tickets
    const adminBookRes = await request(app)
      .post('/api/v1/bookings')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ eventId: event.id, quantity: 1 });
    expect(adminBookRes.status).toBe(201);
    const adminBookingId = adminBookRes.body.data.id as string;

    // My Bookings returns only User A's bookings
    const listARes = await request(app)
      .get('/api/v1/bookings')
      .set('Authorization', `Bearer ${userAToken}`)
      .query({ page: '1', limit: '10' });
    expect(listARes.status).toBe(200);
    expect(listARes.body.meta).toEqual({
      page: 1,
      limit: 10,
      total: 1,
      totalPages: 1,
    });
    expect(listARes.body.data).toHaveLength(1);
    expect(listARes.body.data[0].id).toBe(bookingA1Id);

    // Owner can view detail
    const detailARes = await request(app)
      .get(`/api/v1/bookings/${bookingA1Id}`)
      .set('Authorization', `Bearer ${userAToken}`);
    expect(detailARes.status).toBe(200);
    expect(detailARes.body.data.id).toBe(bookingA1Id);

    // Another USER and ADMIN cannot view or cancel User A's booking -> 403
    for (const otherToken of [userBToken, adminToken]) {
      const forbiddenDetail = await request(app)
        .get(`/api/v1/bookings/${bookingA1Id}`)
        .set('Authorization', `Bearer ${otherToken}`);
      expect(forbiddenDetail.status).toBe(403);
      expect(forbiddenDetail.body.error.code).toBe('FORBIDDEN');

      const forbiddenCancel = await request(app)
        .post(`/api/v1/bookings/${bookingA1Id}/cancel`)
        .set('Authorization', `Bearer ${otherToken}`);
      expect(forbiddenCancel.status).toBe(403);
      expect(forbiddenCancel.body.error.code).toBe('FORBIDDEN');
    }

    // Invalid UUID and nonexistent booking -> 400 / 404 on GET and POST /cancel
    const badIdRes = await request(app)
      .get('/api/v1/bookings/not-a-uuid')
      .set('Authorization', `Bearer ${userAToken}`);
    expect(badIdRes.status).toBe(400);
    expect(badIdRes.body.error.code).toBe('VALIDATION_ERROR');

    const missingRes = await request(app)
      .get('/api/v1/bookings/99999999-9999-4999-8999-999999999999')
      .set('Authorization', `Bearer ${userAToken}`);
    expect(missingRes.status).toBe(404);
    expect(missingRes.body.error.code).toBe('NOT_FOUND');

    const badCancelIdRes = await request(app)
      .post('/api/v1/bookings/not-a-uuid/cancel')
      .set('Authorization', `Bearer ${userAToken}`);
    expect(badCancelIdRes.status).toBe(400);
    expect(badCancelIdRes.body.error.code).toBe('VALIDATION_ERROR');

    const missingCancelRes = await request(app)
      .post('/api/v1/bookings/99999999-9999-4999-8999-999999999999/cancel')
      .set('Authorization', `Bearer ${userAToken}`);
    expect(missingCancelRes.status).toBe(404);
    expect(missingCancelRes.body.error.code).toBe('NOT_FOUND');

    // Owner cancels booking -> 200, seats restored, canCancel becomes false
    const cancelRes = await request(app)
      .post(`/api/v1/bookings/${bookingA1Id}/cancel`)
      .set('Authorization', `Bearer ${userAToken}`);
    expect(cancelRes.status).toBe(200);
    expect(cancelRes.body.data.status).toBe('CANCELLED');
    expect(cancelRes.body.data.cancelledAt).not.toBeNull();
    expect(cancelRes.body.data.canCancel).toBe(false);

    // Double cancel -> 409 BOOKING_ALREADY_CANCELLED
    const doubleCancelRes = await request(app)
      .post(`/api/v1/bookings/${bookingA1Id}/cancel`)
      .set('Authorization', `Bearer ${userAToken}`);
    expect(doubleCancelRes.status).toBe(409);
    expect(doubleCancelRes.body.error.code).toBe('BOOKING_ALREADY_CANCELLED');

    // Once event starts, ADMIN cannot cancel their own booking -> 409 EVENT_ALREADY_STARTED
    currentTime = new Date('2027-06-01T19:00:00.000Z');
    const startedCancelRes = await request(app)
      .post(`/api/v1/bookings/${adminBookingId}/cancel`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(startedCancelRes.status).toBe(409);
    expect(startedCancelRes.body.error.code).toBe('EVENT_ALREADY_STARTED');
  });

  it('lists past, cancelled, and upcoming bookings in bookedAt DESC order with multi-page pagination and accurate canCancel', async () => {
    const { userId: userAId, token: userAToken } = await seedUserAndToken(
      'history-a@example.com',
      'USER',
    );
    const { userId: userBId } = await seedUserAndToken('history-b@example.com', 'USER');

    const pastEvent = await seedEvent({
      eventCode: 'EVT-PAST-HIST',
      dateTime: new Date('2026-12-01T19:00:00.000Z'),
    });
    const upcomingEvent = await seedEvent({
      eventCode: 'EVT-UP-HIST',
      dateTime: new Date('2027-08-01T19:00:00.000Z'),
    });

    // Seed 3 bookings for User A with controlled bookedAt timestamps, plus 1 for User B
    const pastConfirmed = await prisma.booking.create({
      data: {
        userId: userAId,
        eventId: pastEvent.id,
        quantity: 1,
        ticketPriceAtBooking: new Prisma.Decimal('50.00'),
        totalPrice: new Prisma.Decimal('50.00'),
        status: 'CONFIRMED',
        bookedAt: new Date('2026-11-15T10:00:00.000Z'),
      },
    });
    const upcomingCancelled = await prisma.booking.create({
      data: {
        userId: userAId,
        eventId: upcomingEvent.id,
        quantity: 2,
        ticketPriceAtBooking: new Prisma.Decimal('50.00'),
        totalPrice: new Prisma.Decimal('100.00'),
        status: 'CANCELLED',
        bookedAt: new Date('2026-12-20T10:00:00.000Z'),
        cancelledAt: new Date('2026-12-21T10:00:00.000Z'),
      },
    });
    const upcomingConfirmed = await prisma.booking.create({
      data: {
        userId: userAId,
        eventId: upcomingEvent.id,
        quantity: 1,
        ticketPriceAtBooking: new Prisma.Decimal('50.00'),
        totalPrice: new Prisma.Decimal('50.00'),
        status: 'CONFIRMED',
        bookedAt: new Date('2026-12-30T10:00:00.000Z'),
      },
    });
    await prisma.booking.create({
      data: {
        userId: userBId,
        eventId: upcomingEvent.id,
        quantity: 1,
        ticketPriceAtBooking: new Prisma.Decimal('50.00'),
        totalPrice: new Prisma.Decimal('50.00'),
        status: 'CONFIRMED',
        bookedAt: new Date('2026-12-31T10:00:00.000Z'),
      },
    });

    const page1Res = await request(app)
      .get('/api/v1/bookings')
      .set('Authorization', `Bearer ${userAToken}`)
      .query({ page: '1', limit: '2' });

    expect(page1Res.status).toBe(200);
    expect(page1Res.body.meta).toEqual({
      page: 1,
      limit: 2,
      total: 3,
      totalPages: 2,
    });
    expect(page1Res.body.data).toHaveLength(2);
    expect(page1Res.body.data.map((b: { id: string }) => b.id)).toEqual([
      upcomingConfirmed.id,
      upcomingCancelled.id,
    ]);
    expect(page1Res.body.data[0].canCancel).toBe(true);
    expect(page1Res.body.data[1].status).toBe('CANCELLED');
    expect(page1Res.body.data[1].canCancel).toBe(false);

    const page2Res = await request(app)
      .get('/api/v1/bookings')
      .set('Authorization', `Bearer ${userAToken}`)
      .query({ page: '2', limit: '2' });

    expect(page2Res.status).toBe(200);
    expect(page2Res.body.meta).toEqual({
      page: 2,
      limit: 2,
      total: 3,
      totalPages: 2,
    });
    expect(page2Res.body.data).toHaveLength(1);
    expect(page2Res.body.data[0].id).toBe(pastConfirmed.id);
    expect(page2Res.body.data[0].canCancel).toBe(false);
    expect(page2Res.body.data[0].event.eventCode).toBe('EVT-PAST-HIST');
  });

  it('serializes concurrent HTTP POST /api/v1/bookings requests for the last seat without overselling', async () => {
    const userA = await seedUserAndToken('race-a@example.com', 'USER');
    const userB = await seedUserAndToken('race-b@example.com', 'USER');
    const event = await seedEvent({
      eventCode: 'EVT-HTTP-RACE',
      totalCapacity: 1,
      availableSeats: 1,
    });

    const [resA, resB] = await Promise.all([
      request(app)
        .post('/api/v1/bookings')
        .set('Authorization', `Bearer ${userA.token}`)
        .send({ eventId: event.id, quantity: 1 }),
      request(app)
        .post('/api/v1/bookings')
        .set('Authorization', `Bearer ${userB.token}`)
        .send({ eventId: event.id, quantity: 1 }),
    ]);

    const responses = [resA, resB];
    const successes = responses.filter((r) => r.status === 201);
    const conflicts = responses.filter((r) => r.status === 409);

    expect(successes).toHaveLength(1);
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0]?.body.error.code).toBe('INSUFFICIENT_SEATS');

    const bookings = await prisma.booking.findMany({ where: { eventId: event.id } });
    expect(bookings).toHaveLength(1);
    expect([userA.userId, userB.userId]).toContain(bookings[0]?.userId);
    expect(bookings[0]?.status).toBe('CONFIRMED');

    const updatedEvent = await prisma.event.findUnique({ where: { id: event.id } });
    expect(updatedEvent?.availableSeats).toBe(0);
    expect(updatedEvent?.totalCapacity).toBe(1);
  });

  it('serializes concurrent HTTP POST /api/v1/bookings/:id/cancel requests and restores seats exactly once', async () => {
    const buyer = await seedUserAndToken('cancel-race@example.com', 'USER');
    const event = await seedEvent({
      eventCode: 'EVT-CANCEL-RACE',
      totalCapacity: 5,
      availableSeats: 5,
    });

    const createRes = await request(app)
      .post('/api/v1/bookings')
      .set('Authorization', `Bearer ${buyer.token}`)
      .send({ eventId: event.id, quantity: 2 });
    expect(createRes.status).toBe(201);
    const bookingId = createRes.body.data.id as string;

    const [cancelA, cancelB] = await Promise.all([
      request(app)
        .post(`/api/v1/bookings/${bookingId}/cancel`)
        .set('Authorization', `Bearer ${buyer.token}`),
      request(app)
        .post(`/api/v1/bookings/${bookingId}/cancel`)
        .set('Authorization', `Bearer ${buyer.token}`),
    ]);

    const responses = [cancelA, cancelB];
    const successes = responses.filter((r) => r.status === 200);
    const conflicts = responses.filter((r) => r.status === 409);

    expect(successes).toHaveLength(1);
    expect(conflicts).toHaveLength(1);
    expect(successes[0]?.body.data.status).toBe('CANCELLED');
    expect(successes[0]?.body.data.canCancel).toBe(false);
    expect(conflicts[0]?.body.error.code).toBe('BOOKING_ALREADY_CANCELLED');

    const booking = await prisma.booking.findUnique({ where: { id: bookingId } });
    expect(booking?.status).toBe('CANCELLED');

    const updatedEvent = await prisma.event.findUnique({ where: { id: event.id } });
    expect(updatedEvent?.availableSeats).toBe(5);
    expect(updatedEvent?.totalCapacity).toBe(5);
  });
});
