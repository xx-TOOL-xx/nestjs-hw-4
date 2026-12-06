import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { App } from 'supertest/types';
import { DataSource } from 'typeorm';
import {
  Http,
  logIn,
  PASSWORD,
  signUp,
  signUpAdmin,
  startApp,
  TestUser,
  uniqueEmail,
} from './helpers';

type Method = 'GET' | 'POST' | 'PATCH' | 'DELETE';
type Route = `${Method} ${string}`;

/** The three groups of the task, every route of the API in exactly one. */
const PUBLIC: Route[] = [
  'POST /auth/register',
  'POST /auth/login',
  'POST /auth/refresh',
  'GET /films',
  'GET /films/{id}',
  'GET /halls',
  'GET /halls/{id}',
  'GET /showings',
  'GET /showings/{id}',
  'GET /showings/{id}/seats',
];
const ADMIN_ONLY: Route[] = [
  'POST /films',
  'PATCH /films/{id}',
  'DELETE /films/{id}',
  'POST /halls',
  'DELETE /halls/{id}',
  'GET /bookings',
  'POST /showings',
  'GET /showings/{id}/bookings',
];
const ANY_USER: Route[] = [
  'POST /showings/{id}/bookings',
  'DELETE /bookings/{id}',
  'GET /bookings/my',
  'POST /auth/logout',
  'GET /auth/me',
];

const inDays = (days: number): string =>
  new Date(Date.now() + days * 86_400_000).toISOString();

describe('Access rules (e2e)', () => {
  let app: INestApplication<App>;
  let http: Http;
  let dataSource: DataSource;
  let admin: TestUser;
  let viewer: TestUser;

  let filmId: string;
  let hallId: string;
  let showingId: string;

  /** Sends `route` with the ids above filled in, as `user` or without a token. */
  const call = (route: Route, user?: TestUser, body?: object) => {
    const [method, template] = route.split(' ') as [Method, string];
    const id = template.startsWith('/films')
      ? filmId
      : template.startsWith('/halls')
        ? hallId
        : template.startsWith('/showings')
          ? showingId
          : randomUUID();
    const path = template.replace('{id}', id);
    const request = http[method.toLowerCase() as Lowercase<Method>](path);
    if (user !== undefined) {
      request.set(user.auth);
    }
    return body === undefined ? request : request.send(body);
  };

  beforeAll(async () => {
    ({ app, http, dataSource } = await startApp());
    admin = await signUpAdmin(http, dataSource);
    viewer = await signUp(http);

    const film = await http
      .post('/films')
      .set(admin.auth)
      .send({ title: 'Access', durationMinutes: 100, releaseYear: 2020 })
      .expect(201);
    filmId = film.body.id;
    const hall = await http
      .post('/halls')
      .set(admin.auth)
      .send({ name: 'Access hall', rows: 2, seatsPerRow: 2 })
      .expect(201);
    hallId = hall.body.id;
    const showing = await http
      .post('/showings')
      .set(admin.auth)
      .send({ filmId, hallId, startsAt: inDays(1), price: 1000 })
      .expect(201);
    showingId = showing.body.id;
  });

  afterAll(async () => {
    await app.close();
  });

  describe('without a token', () => {
    it('serves every public route', async () => {
      const email = uniqueEmail('public');
      await call('POST /auth/register', undefined, {
        email,
        password: PASSWORD,
      }).expect(201);
      const { body } = await call('POST /auth/login', undefined, {
        email,
        password: PASSWORD,
      }).expect(200);
      await call('POST /auth/refresh', undefined, {
        refreshToken: body.refreshToken,
      }).expect(200);

      for (const route of PUBLIC.filter((r) => r.startsWith('GET'))) {
        const response = await call(route);
        expect([route, response.status]).toEqual([route, 200]);
      }
    });

    it.each([...ADMIN_ONLY, ...ANY_USER])(
      'answers 401 to %s',
      async (route) => {
        const { body } = await call(route).expect(401);

        expect(body.message).toMatch(/^Missing access token/);
      },
    );

    it('answers 401 before it looks at the body or the id', async () => {
      await http.post('/films').send({}).expect(401);
      await http.delete('/bookings/not-a-uuid').expect(401);
    });
  });

  describe('with the token of a user', () => {
    it.each(ADMIN_ONLY)('answers 403 to %s', async (route) => {
      const { body } = await call(route, viewer, {}).expect(403);

      expect(body).toEqual({
        statusCode: 403,
        message: 'Only the admin role may do this',
        error: 'Forbidden',
        path: expect.any(String),
        timestamp: expect.any(String),
      });
    });

    it('changes nothing when it is refused', async () => {
      await call('DELETE /films/{id}', viewer).expect(403);
      await call('DELETE /halls/{id}', viewer).expect(403);
      await call('PATCH /films/{id}', viewer, { title: 'Hacked' }).expect(403);

      const { body } = await http.get(`/films/${filmId}`).expect(200);
      expect(body.title).toBe('Access');
      await http.get(`/halls/${hallId}`).expect(200);
    });

    it('serves every route for signed-in users', async () => {
      const booking = await call('POST /showings/{id}/bookings', viewer, {
        seats: [{ row: 1, seat: 1 }],
      }).expect(201);
      await call('GET /bookings/my', viewer).expect(200);
      await call('GET /auth/me', viewer).expect(200);
      await http
        .delete(`/bookings/${booking.body.id}`)
        .set(viewer.auth)
        .expect(204);
      await call('POST /auth/logout', viewer, {
        refreshToken: viewer.refreshToken,
      }).expect(204);
    });
  });

  describe('with the token of an administrator', () => {
    it('serves every admin route', async () => {
      await call('GET /bookings', admin).expect(200);
      await call('GET /showings/{id}/bookings', admin).expect(200);
      await call('PATCH /films/{id}', admin, { durationMinutes: 101 }).expect(
        200,
      );
      await call('POST /showings', admin, {
        filmId,
        hallId,
        startsAt: inDays(2),
        price: 1000,
      }).expect(201);

      const film = await call('POST /films', admin, {
        title: 'Spare',
        durationMinutes: 90,
        releaseYear: 2000,
      }).expect(201);
      await http.delete(`/films/${film.body.id}`).set(admin.auth).expect(204);

      const hall = await call('POST /halls', admin, {
        name: 'Spare hall',
        rows: 1,
        seatsPerRow: 1,
      }).expect(201);
      await http.delete(`/halls/${hall.body.id}`).set(admin.auth).expect(204);
    });

    it('serves the routes for signed-in users as well', async () => {
      const { body } = await call('POST /showings/{id}/bookings', admin, {
        seats: [{ row: 2, seat: 2 }],
      }).expect(201);
      expect(body.userId).toBe(admin.id);

      const mine = await call('GET /bookings/my', admin).expect(200);
      expect(mine.body.map((b: { id: string }) => b.id)).toEqual([body.id]);
      await call('GET /auth/me', admin).expect(200);
    });

    it('loses the admin routes with the role, after the next refresh', async () => {
      const demoted = await signUpAdmin(http, dataSource);
      await dataSource.query(`UPDATE users SET role = 'user' WHERE id = $1`, [
        demoted.id,
      ]);

      const { accessToken } = await logIn(http, demoted.email);
      await http
        .get('/bookings')
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(403);
    });
  });

  describe('Swagger document', () => {
    type Operation = {
      security?: Record<string, string[]>[];
      responses: Record<string, unknown>;
    };
    let document: {
      paths: Record<string, Record<string, Operation>>;
      components: { securitySchemes?: Record<string, unknown> };
    };
    let operations: Map<Route, Operation>;

    beforeAll(async () => {
      const { body } = await http.get('/docs-json').expect(200);
      document = body;
      operations = new Map(
        Object.entries(document.paths).flatMap(([path, methods]) =>
          Object.entries(methods).map(
            ([method, operation]) =>
              [`${method.toUpperCase()} ${path}` as Route, operation] as const,
          ),
        ),
      );
    });

    it('is served without a token', async () => {
      await http.get('/docs').expect(200);
    });

    it('puts every route into exactly one access group', () => {
      const grouped = [...PUBLIC, ...ADMIN_ONLY, ...ANY_USER];

      expect(new Set(grouped).size).toBe(grouped.length);
      expect([...operations.keys()].sort()).toEqual([...grouped].sort());
    });

    it('describes the Bearer scheme', () => {
      expect(document.components.securitySchemes).toEqual({
        bearer: expect.objectContaining({
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
        }),
      });
    });

    it('marks every protected route with the lock and its 401', () => {
      for (const route of [...ADMIN_ONLY, ...ANY_USER]) {
        const operation = operations.get(route)!;
        expect([route, operation.security]).toEqual([route, [{ bearer: [] }]]);
        expect([route, Object.keys(operation.responses)]).toEqual([
          route,
          expect.arrayContaining(['401']),
        ]);
      }
    });

    it('documents 403 where a role or the owner can forbid access', () => {
      for (const route of [...ADMIN_ONLY, 'DELETE /bookings/{id}' as Route]) {
        expect([route, Object.keys(operations.get(route)!.responses)]).toEqual([
          route,
          expect.arrayContaining(['403']),
        ]);
      }
    });

    it('leaves the public routes without the lock', () => {
      for (const route of PUBLIC) {
        expect([route, operations.get(route)!.security]).toEqual([
          route,
          undefined,
        ]);
      }
    });

    it('agrees with what the API does without a token', async () => {
      for (const [route, operation] of operations) {
        const response = await call(route);
        const locked = operation.security !== undefined;
        expect([route, response.status === 401]).toEqual([route, locked]);
      }
    });
  });
});
