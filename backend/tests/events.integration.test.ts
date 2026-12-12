import { Prisma } from '../src/generated/prisma/client.js';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { AuthService } from '../src/modules/auth/auth.service.js';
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

describe('Events HTTP API (Express + PostgreSQL Integration)', () => {
  const prisma = createTestPrismaClient();
  const userRepository = new PrismaUserRepository(prisma);
  const eventRepository = new PrismaEventRepository(prisma);
  const passwordHasher = new Argon2PasswordHasher();
  const tokenService = new JwtTokenService(TEST_TOKEN_CONFIG);
  const authService = new AuthService({ userRepository, passwordHasher, tokenService });
  const authenticate = createAuthenticateMiddleware({ tokenService, userRepository });

  let currentTime = new Date('2027-01-01T12:00:00.000Z');
  const clock: Clock = {
    now: () => new Date(currentTime),
  };

  const eventService = new EventService({ eventRepository, clock });

  const app = createApp({
    corsOrigins: ['http://localhost:5173'],
    checkDbHealth: () => Promise.resolve(true),
    authService,
    loginRateLimiter: createLoginRateLimiter({ skip: () => true }),
    registerRateLimiter: createRegisterRateLimiter({ skip: () => true }),
    authenticate,
    eventService,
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

  async function seedUserAndToken(email: string, role: 'USER' | 'ADMIN') {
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

  describe('Public endpoints', () => {
    it('GET /api/v1/events returns only upcoming events (including sold-out), supports filters, inclusive bounds, and pagination', async () => {
      await prisma.event.createMany({
        data: [
          {
            eventCode: 'PAST-01',
            name: 'Past Show',
            venue: 'Old Theater',
            category: 'Music',
            dateTime: new Date('2026-12-31T23:59:59.000Z'),
            ticketPrice: new Prisma.Decimal('25.00'),
            totalCapacity: 50,
            availableSeats: 50,
          },
          {
            eventCode: 'EXACT-NOW-01',
            name: 'Exact Now Show',
            venue: 'Old Theater',
            category: 'Music',
            dateTime: new Date('2027-01-01T12:00:00.000Z'),
            ticketPrice: new Prisma.Decimal('30.00'),
            totalCapacity: 50,
            availableSeats: 50,
          },
          {
            eventCode: 'UP-01',
            name: 'Jazz Evening',
            description: 'Sold out but upcoming',
            venue: 'Blue Note',
            category: 'Music',
            dateTime: new Date('2027-03-01T19:00:00.000Z'),
            ticketPrice: new Prisma.Decimal('40.00'),
            totalCapacity: 100,
            availableSeats: 0,
          },
          {
            eventCode: 'UP-02',
            name: 'Jazz Festival',
            venue: 'Blue Note',
            category: 'Music',
            dateTime: new Date('2027-04-01T19:00:00.000Z'),
            ticketPrice: new Prisma.Decimal('80.00'),
            totalCapacity: 200,
            availableSeats: 150,
          },
          {
            eventCode: 'UP-03',
            name: 'Rock Arena',
            venue: 'Stadium',
            category: 'Music',
            dateTime: new Date('2027-05-01T19:00:00.000Z'),
            ticketPrice: new Prisma.Decimal('120.00'),
            totalCapacity: 500,
            availableSeats: 500,
          },
        ],
      });

      const listRes = await request(app).get('/api/v1/events');
      expect(listRes.status).toBe(200);
      expect(listRes.body.meta).toEqual({
        page: 1,
        limit: 20,
        total: 3,
        totalPages: 1,
      });
      expect(listRes.body.data.map((e: { eventCode: string }) => e.eventCode)).toEqual([
        'UP-01',
        'UP-02',
        'UP-03',
      ]);
      expect(typeof listRes.body.data[0].ticketPrice).toBe('number');
      expect(listRes.body.data[0].availableSeats).toBe(0);

      const filteredRes = await request(app).get('/api/v1/events').query({
        name: 'jazz',
        venue: 'blue',
        category: 'mus',
        startDate: '2027-03-01T19:00:00.000Z',
        endDate: '2027-03-01T19:00:00.000Z',
        minPrice: '40',
        maxPrice: '40',
      });
      expect(filteredRes.status).toBe(200);
      expect(filteredRes.body.data).toHaveLength(1);
      expect(filteredRes.body.data[0].eventCode).toBe('UP-01');

      const pagedRes = await request(app).get('/api/v1/events').query({ page: '2', limit: '2' });
      expect(pagedRes.status).toBe(200);
      expect(pagedRes.body.meta).toEqual({
        page: 2,
        limit: 2,
        total: 3,
        totalPages: 2,
      });
      expect(pagedRes.body.data.map((e: { eventCode: string }) => e.eventCode)).toEqual(['UP-03']);

      const invalidPriceRangeRes = await request(app).get('/api/v1/events').query({
        minPrice: '100',
        maxPrice: '20',
      });
      expect(invalidPriceRangeRes.status).toBe(400);
      expect(invalidPriceRangeRes.body.error.code).toBe('VALIDATION_ERROR');

      const invalidDateRangeRes = await request(app).get('/api/v1/events').query({
        startDate: '2027-06-01T00:00:00.000Z',
        endDate: '2027-05-01T00:00:00.000Z',
      });
      expect(invalidDateRangeRes.status).toBe(400);
      expect(invalidDateRangeRes.body.error.code).toBe('VALIDATION_ERROR');
    });

    it('GET /api/v1/events/:id returns event details or 400/404', async () => {
      const created = await prisma.event.create({
        data: {
          eventCode: 'DETAIL-01',
          name: 'Symphony',
          description: 'Classical',
          venue: 'Concert Hall',
          category: 'Music',
          dateTime: new Date('2027-06-15T19:00:00.000Z'),
          ticketPrice: new Prisma.Decimal('65.50'),
          totalCapacity: 300,
          availableSeats: 250,
        },
      });

      const okRes = await request(app).get(`/api/v1/events/${created.id}`);
      expect(okRes.status).toBe(200);
      expect(okRes.body.data.id).toBe(created.id);
      expect(okRes.body.data.ticketPrice).toBe(65.5);
      expect(okRes.body.data.totalCapacity).toBe(300);
      expect(okRes.body.data.availableSeats).toBe(250);

      const invalidIdRes = await request(app).get('/api/v1/events/not-a-uuid');
      expect(invalidIdRes.status).toBe(400);
      expect(invalidIdRes.body.error.code).toBe('VALIDATION_ERROR');

      const missingRes = await request(app).get(
        '/api/v1/events/11111111-1111-4111-8111-111111111111',
      );
      expect(missingRes.status).toBe(404);
      expect(missingRes.body.error.code).toBe('NOT_FOUND');
    });

    it('treats SQL-injection-like filter values in name, venue, and category as literal strings without errors or data leakage', async () => {
      await prisma.event.createMany({
        data: [
          {
            eventCode: 'SQLI-01',
            name: 'Jazz Evening',
            venue: 'Blue Note',
            category: 'Music',
            dateTime: new Date('2027-06-01T19:00:00.000Z'),
            ticketPrice: new Prisma.Decimal('40.00'),
            totalCapacity: 50,
            availableSeats: 50,
          },
          {
            eventCode: 'SQLI-02',
            name: 'Rock Night',
            venue: 'Grand Hall',
            category: 'Concert',
            dateTime: new Date('2027-06-02T19:00:00.000Z'),
            ticketPrice: new Prisma.Decimal('60.00'),
            totalCapacity: 80,
            availableSeats: 80,
          },
        ],
      });

      const [nameRes, venueRes, categoryRes] = await Promise.all([
        request(app).get('/api/v1/events').query({ name: "' OR '1'='1" }),
        request(app).get('/api/v1/events').query({ venue: "%' OR 1=1 --" }),
        request(app).get('/api/v1/events').query({ category: "'; DELETE FROM events; --" }),
      ]);

      for (const res of [nameRes, venueRes, categoryRes]) {
        expect(res.status).toBe(200);
        expect(res.body.data).toEqual([]);
        expect(res.body.meta.total).toBe(0);
      }

      expect(await prisma.event.count()).toBe(2);
      const remaining = await prisma.event.findMany({
        where: { eventCode: { in: ['SQLI-01', 'SQLI-02'] } },
      });
      expect(remaining).toHaveLength(2);

      const normalRes = await request(app).get('/api/v1/events').query({ name: 'Jazz' });
      expect(normalRes.status).toBe(200);
      expect(normalRes.body.data).toHaveLength(1);
      expect(normalRes.body.data[0].eventCode).toBe('SQLI-01');
    });
  });

  describe('Admin endpoints & RBAC', () => {
    it('enforces 401 unauthenticated and 403 USER role on all admin event endpoints', async () => {
      const { token: userToken } = await seedUserAndToken('user@example.com', 'USER');
      const fakeId = '11111111-1111-4111-8111-111111111111';

      const endpoints = [
        () => request(app).get('/api/v1/admin/events'),
        () => request(app).post('/api/v1/admin/events').send({}),
        () => request(app).put(`/api/v1/admin/events/${fakeId}`).send({}),
        () => request(app).post(`/api/v1/admin/events/${fakeId}/seats`).send({ seatsToAdd: 5 }),
        () => request(app).delete(`/api/v1/admin/events/${fakeId}`),
      ];

      for (const makeReq of endpoints) {
        const unauthRes = await makeReq();
        expect(unauthRes.status).toBe(401);
      }

      const authedEndpoints = [
        () => request(app).get('/api/v1/admin/events').set('Authorization', `Bearer ${userToken}`),
        () =>
          request(app)
            .post('/api/v1/admin/events')
            .set('Authorization', `Bearer ${userToken}`)
            .send({}),
        () =>
          request(app)
            .put(`/api/v1/admin/events/${fakeId}`)
            .set('Authorization', `Bearer ${userToken}`)
            .send({}),
        () =>
          request(app)
            .post(`/api/v1/admin/events/${fakeId}/seats`)
            .set('Authorization', `Bearer ${userToken}`)
            .send({ seatsToAdd: 5 }),
        () =>
          request(app)
            .delete(`/api/v1/admin/events/${fakeId}`)
            .set('Authorization', `Bearer ${userToken}`),
      ];

      for (const makeReq of authedEndpoints) {
        const forbiddenRes = await makeReq();
        expect(forbiddenRes.status).toBe(403);
        expect(forbiddenRes.body.error.code).toBe('FORBIDDEN');
      }
    });

    it('supports full admin lifecycle: create, list all (including past), update, add seats, and delete', async () => {
      const { userId: adminId, token: adminToken } = await seedUserAndToken(
        'admin@example.com',
        'ADMIN',
      );

      // Seed one past event and one event starting at exact currentTime
      await prisma.event.createMany({
        data: [
          {
            eventCode: 'PAST-ADMIN-01',
            name: 'Past Admin Event',
            venue: 'Archive Hall',
            category: 'Talk',
            dateTime: new Date('2026-10-01T10:00:00.000Z'),
            ticketPrice: new Prisma.Decimal('10.00'),
            totalCapacity: 20,
            availableSeats: 5,
          },
          {
            eventCode: 'EXACT-NOW-ADMIN-01',
            name: 'Exact Now Admin Event',
            venue: 'Archive Hall',
            category: 'Talk',
            dateTime: new Date('2027-01-01T12:00:00.000Z'),
            ticketPrice: new Prisma.Decimal('15.00'),
            totalCapacity: 25,
            availableSeats: 25,
          },
        ],
      });

      // Create upcoming event
      const createRes = await request(app)
        .post('/api/v1/admin/events')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          eventCode: '  new-evt-01 ',
          name: 'Admin Created Event',
          description: 'Opening night',
          venue: 'Grand Theater',
          category: 'Theater',
          dateTime: '2027-08-15T19:30:00Z',
          ticketPrice: 75,
          availableSeats: 100,
        });

      expect(createRes.status).toBe(201);
      expect(createRes.body.data.eventCode).toBe('NEW-EVT-01');
      expect(createRes.body.data.totalCapacity).toBe(100);
      expect(createRes.body.data.availableSeats).toBe(100);
      const eventId = createRes.body.data.id as string;

      // Duplicate normalized code -> 409
      const dupRes = await request(app)
        .post('/api/v1/admin/events')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          eventCode: 'NEW-EVT-01',
          name: 'Duplicate',
          venue: 'Grand Theater',
          category: 'Theater',
          dateTime: '2027-09-15T19:30:00Z',
          ticketPrice: 50,
          availableSeats: 50,
        });
      expect(dupRes.status).toBe(409);

      // Past event creation -> 400
      const pastCreateRes = await request(app)
        .post('/api/v1/admin/events')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          eventCode: 'PAST-CREATE',
          name: 'Past',
          venue: 'Grand Theater',
          category: 'Theater',
          dateTime: '2026-01-01T19:30:00Z',
          ticketPrice: 50,
          availableSeats: 50,
        });
      expect(pastCreateRes.status).toBe(400);

      // Admin list includes past, exact-now, and upcoming
      const adminListRes = await request(app)
        .get('/api/v1/admin/events')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(adminListRes.status).toBe(200);
      expect(adminListRes.body.meta.total).toBe(3);

      // Admin list supports valid filters and rejects inverted ranges
      const adminFilteredRes = await request(app)
        .get('/api/v1/admin/events')
        .set('Authorization', `Bearer ${adminToken}`)
        .query({
          name: 'exact now',
          venue: 'archive',
          category: 'talk',
          minPrice: '15',
          maxPrice: '15',
        });
      expect(adminFilteredRes.status).toBe(200);
      expect(adminFilteredRes.body.data).toHaveLength(1);
      expect(adminFilteredRes.body.data[0].eventCode).toBe('EXACT-NOW-ADMIN-01');

      const adminInvertedDateRes = await request(app)
        .get('/api/v1/admin/events')
        .set('Authorization', `Bearer ${adminToken}`)
        .query({
          startDate: '2027-06-01T00:00:00.000Z',
          endDate: '2027-05-01T00:00:00.000Z',
        });
      expect(adminInvertedDateRes.status).toBe(400);
      expect(adminInvertedDateRes.body.error.code).toBe('VALIDATION_ERROR');

      const adminInvertedPriceRes = await request(app)
        .get('/api/v1/admin/events')
        .set('Authorization', `Bearer ${adminToken}`)
        .query({
          minPrice: '100',
          maxPrice: '10',
        });
      expect(adminInvertedPriceRes.status).toBe(400);
      expect(adminInvertedPriceRes.body.error.code).toBe('VALIDATION_ERROR');

      // Invalid UUID returns 400 and nonexistent UUID returns 404 for PUT, Add Seats, and DELETE
      const missingId = '99999999-9999-4999-8999-999999999999';
      const validPutPayload = {
        eventCode: 'MISSING-01',
        name: 'Missing',
        description: null,
        venue: 'Hall',
        category: 'Drama',
        dateTime: '2027-08-20T19:30:00Z',
        ticketPrice: 50,
      };

      const invalidPutRes = await request(app)
        .put('/api/v1/admin/events/not-a-uuid')
        .set('Authorization', `Bearer ${adminToken}`)
        .send(validPutPayload);
      expect(invalidPutRes.status).toBe(400);
      expect(invalidPutRes.body.error.code).toBe('VALIDATION_ERROR');

      const missingPutRes = await request(app)
        .put(`/api/v1/admin/events/${missingId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send(validPutPayload);
      expect(missingPutRes.status).toBe(404);
      expect(missingPutRes.body.error.code).toBe('NOT_FOUND');

      const invalidSeatsRes = await request(app)
        .post('/api/v1/admin/events/not-a-uuid/seats')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ seatsToAdd: 5 });
      expect(invalidSeatsRes.status).toBe(400);
      expect(invalidSeatsRes.body.error.code).toBe('VALIDATION_ERROR');

      const missingSeatsRes = await request(app)
        .post(`/api/v1/admin/events/${missingId}/seats`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ seatsToAdd: 5 });
      expect(missingSeatsRes.status).toBe(404);
      expect(missingSeatsRes.body.error.code).toBe('NOT_FOUND');

      const invalidDeleteRes = await request(app)
        .delete('/api/v1/admin/events/not-a-uuid')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(invalidDeleteRes.status).toBe(400);
      expect(invalidDeleteRes.body.error.code).toBe('VALIDATION_ERROR');

      const missingDeleteRes = await request(app)
        .delete(`/api/v1/admin/events/${missingId}`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(missingDeleteRes.status).toBe(404);
      expect(missingDeleteRes.body.error.code).toBe('NOT_FOUND');

      // Update rejects capacity fields -> 400
      const rejectCapRes = await request(app)
        .put(`/api/v1/admin/events/${eventId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          eventCode: 'NEW-EVT-01',
          name: 'Updated Name',
          description: null,
          venue: 'Grand Theater',
          category: 'Theater',
          dateTime: '2027-08-20T19:30:00Z',
          ticketPrice: 80,
          totalCapacity: 200,
        });
      expect(rejectCapRes.status).toBe(400);

      // Valid metadata update -> 200
      const updateRes = await request(app)
        .put(`/api/v1/admin/events/${eventId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          eventCode: 'new-evt-01-rev',
          name: 'Updated Name',
          description: null,
          venue: 'New Theater',
          category: 'Drama',
          dateTime: '2027-08-20T19:30:00Z',
          ticketPrice: 80,
        });
      expect(updateRes.status).toBe(200);
      expect(updateRes.body.data.eventCode).toBe('NEW-EVT-01-REV');
      expect(updateRes.body.data.totalCapacity).toBe(100);
      expect(updateRes.body.data.availableSeats).toBe(100);

      // Add seats -> 200
      const addSeatsRes = await request(app)
        .post(`/api/v1/admin/events/${eventId}/seats`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ seatsToAdd: 25 });
      expect(addSeatsRes.status).toBe(200);
      expect(addSeatsRes.body.data.totalCapacity).toBe(125);
      expect(addSeatsRes.body.data.availableSeats).toBe(125);

      // Updating an already-started event -> 409 EVENT_ALREADY_STARTED
      currentTime = new Date('2027-08-20T19:30:00.000Z');
      const startedUpdateRes = await request(app)
        .put(`/api/v1/admin/events/${eventId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          eventCode: 'NEW-EVT-01-REV',
          name: 'Too Late',
          description: null,
          venue: 'New Theater',
          category: 'Drama',
          dateTime: '2027-09-20T19:30:00Z',
          ticketPrice: 80,
        });
      expect(startedUpdateRes.status).toBe(409);
      expect(startedUpdateRes.body.error.code).toBe('EVENT_ALREADY_STARTED');

      // Delete succeeds when zero bookings exist -> 204
      const deleteOkRes = await request(app)
        .delete(`/api/v1/admin/events/${eventId}`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(deleteOkRes.status).toBe(204);

      // Event with booking cannot be deleted -> 409 EVENT_HAS_BOOKINGS
      const bookedEvent = await prisma.event.create({
        data: {
          eventCode: 'BOOKED-01',
          name: 'Booked Show',
          venue: 'Hall',
          category: 'Music',
          dateTime: new Date('2027-12-01T18:00:00.000Z'),
          ticketPrice: new Prisma.Decimal('30.00'),
          totalCapacity: 50,
          availableSeats: 49,
        },
      });
      await prisma.booking.create({
        data: {
          userId: adminId,
          eventId: bookedEvent.id,
          quantity: 1,
          ticketPriceAtBooking: new Prisma.Decimal('30.00'),
          totalPrice: new Prisma.Decimal('30.00'),
          status: 'CONFIRMED',
        },
      });

      const deleteBlockedRes = await request(app)
        .delete(`/api/v1/admin/events/${bookedEvent.id}`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(deleteBlockedRes.status).toBe(409);
      expect(deleteBlockedRes.body.error.code).toBe('EVENT_HAS_BOOKINGS');
    });
  });
});
