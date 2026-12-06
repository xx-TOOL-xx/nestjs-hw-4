import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { compare } from 'bcrypt';
import { createHash } from 'node:crypto';
import { App } from 'supertest/types';
import { DataSource } from 'typeorm';
import {
  bearer,
  Http,
  logIn,
  PASSWORD,
  signUp,
  signUpAdmin,
  startApp,
  TestUser,
  uniqueEmail,
} from './helpers';

const sha256 = (value: string): string =>
  createHash('sha256').update(value).digest('hex');

/** The claims of a JWT, read without checking the signature. */
const claims = (token: string): Record<string, unknown> =>
  JSON.parse(
    Buffer.from(token.split('.')[1], 'base64url').toString('utf8'),
  ) as Record<string, unknown>;

const base64url = (value: object): string =>
  Buffer.from(JSON.stringify(value)).toString('base64url');

describe('Authentication (e2e)', () => {
  let app: INestApplication<App>;
  let http: Http;
  let dataSource: DataSource;
  let jwtService: JwtService;
  let config: ConfigService;

  /** The refresh token rows of a user, as stored. */
  const storedTokens = async (
    userId: string,
  ): Promise<{ token_hash: string; expires_at: Date }[]> =>
    dataSource.query(
      'SELECT token_hash, expires_at FROM refresh_tokens WHERE user_id = $1 ORDER BY created_at',
      [userId],
    );

  const register = (body: object) => http.post('/auth/register').send(body);

  beforeAll(async () => {
    ({ app, http, dataSource } = await startApp());
    jwtService = app.get(JwtService, { strict: false });
    config = app.get(ConfigService);
  });

  afterAll(async () => {
    await app.close();
  });

  describe('POST /auth/register', () => {
    it('creates a user and returns it without the password or its hash', async () => {
      const email = uniqueEmail('new');

      const { body } = await register({ email, password: PASSWORD }).expect(
        201,
      );

      expect(body).toEqual({
        id: expect.stringMatching(/^[0-9a-f-]{36}$/),
        email,
        role: 'user',
        createdAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/),
      });
      expect(JSON.stringify(body)).not.toMatch(/password|\$2b\$/i);
    });

    it('stores a bcrypt hash of the password, never the password', async () => {
      const email = uniqueEmail('hashed');
      const { body } = await register({ email, password: PASSWORD }).expect(
        201,
      );

      const [row]: { password_hash: string }[] = await dataSource.query(
        'SELECT password_hash FROM users WHERE id = $1',
        [body.id],
      );
      expect(row.password_hash).toMatch(/^\$2b\$10\$[./A-Za-z0-9]{53}$/);
      expect(row.password_hash).not.toContain(PASSWORD);
      await expect(compare(PASSWORD, row.password_hash)).resolves.toBe(true);
    });

    it('ignores a role in the body: a new user is always a user', async () => {
      const { body } = await register({
        email: uniqueEmail('sneaky'),
        password: PASSWORD,
        role: 'admin',
      }).expect(201);

      expect(body.role).toBe('user');
      const [row]: { role: string }[] = await dataSource.query(
        'SELECT role FROM users WHERE id = $1',
        [body.id],
      );
      expect(row.role).toBe('user');
    });

    it('answers 409 for an email that is taken, whatever its case', async () => {
      const email = uniqueEmail('twice');
      await register({ email, password: PASSWORD }).expect(201);

      const { body } = await register({
        email: `  ${email.toUpperCase()} `,
        password: 'another-password',
      }).expect(409);

      expect(body.message).toBe(`User with email ${email} already exists`);
      const [{ count }]: { count: number }[] = await dataSource.query(
        'SELECT count(*)::int AS count FROM users WHERE email = $1',
        [email],
      );
      expect(count).toBe(1);
    });

    it('lets exactly one of several simultaneous registrations win an email', async () => {
      const email = uniqueEmail('race');

      const responses = await Promise.all(
        Array.from({ length: 4 }, () =>
          register({ email, password: PASSWORD }),
        ),
      );

      expect(responses.map((response) => response.status).sort()).toEqual([
        201, 409, 409, 409,
      ]);
    });

    it.each([
      ['a malformed email', { email: 'not-an-email', password: PASSWORD }],
      [
        'a password of 7 characters',
        { email: 'a@example.com', password: '1234567' },
      ],
      [
        'a password over 72 bytes',
        { email: 'a@example.com', password: 'x'.repeat(73) },
      ],
      ['no email', { password: PASSWORD }],
      ['no password', { email: 'a@example.com' }],
      ['a null email', { email: null, password: PASSWORD }],
      ['a null password', { email: 'a@example.com', password: null }],
      [
        'a password that is a number',
        { email: 'a@example.com', password: 12345678 },
      ],
      ['an empty body', {}],
    ])('answers 400 for %s', async (_case, body) => {
      const response = await register(body).expect(400);

      expect(response.body.message).toEqual(expect.any(Array));
    });
  });

  describe('POST /auth/login', () => {
    let user: TestUser;

    beforeAll(async () => {
      user = await signUp(http, 'login');
    });

    it('returns an access token and a refresh token', async () => {
      const { body } = await http
        .post('/auth/login')
        .send({ email: user.email, password: PASSWORD })
        .expect(200);

      expect(Object.keys(body).sort()).toEqual(['accessToken', 'refreshToken']);

      // The access token is a JWT with the user id and the role, living
      // JWT_ACCESS_TTL_MINUTES minutes.
      const access = claims(body.accessToken);
      expect(access).toMatchObject({ sub: user.id, role: 'user' });
      expect(Number(access.exp) - Number(access.iat)).toBe(
        Number(config.get('JWT_ACCESS_TTL_MINUTES')) * 60,
      );

      // The refresh token is an opaque random string, not a JWT.
      expect(body.refreshToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
    });

    it('accepts the email in any case', async () => {
      await logIn(http, user.email.toUpperCase());
    });

    it('stores only the SHA-256 hash of the refresh token, valid for days', async () => {
      const { refreshToken } = await logIn(http, user.email);

      const rows = await storedTokens(user.id);
      const row = rows.find(
        (stored) => stored.token_hash === sha256(refreshToken),
      );
      expect(row).toBeDefined();
      expect(JSON.stringify(rows)).not.toContain(refreshToken);

      const days =
        (new Date(row!.expires_at).getTime() - Date.now()) / 86_400_000;
      const ttl = Number(config.get('REFRESH_TOKEN_TTL_DAYS'));
      expect(days).toBeGreaterThan(ttl - 0.01);
      expect(days).toBeLessThanOrEqual(ttl);
    });

    it('keeps one refresh token per login, so several devices stay signed in', async () => {
      const before = (await storedTokens(user.id)).length;

      const first = await logIn(http, user.email);
      const second = await logIn(http, user.email);

      expect(first.refreshToken).not.toBe(second.refreshToken);
      expect(await storedTokens(user.id)).toHaveLength(before + 2);
    });

    it('gives a wrong password and an unknown email the same 401', async () => {
      const wrongPassword = await http
        .post('/auth/login')
        .send({ email: user.email, password: 'wrong-password' })
        .expect(401);
      const unknownEmail = await http
        .post('/auth/login')
        .send({ email: uniqueEmail('nobody'), password: PASSWORD })
        .expect(401);

      // Everything but the moment of the answer is the same.
      expect({ ...wrongPassword.body, timestamp: 0 }).toEqual({
        ...unknownEmail.body,
        timestamp: 0,
      });
      expect(wrongPassword.body.message).toBe('Invalid email or password');
    });

    it('does not let bcrypt cut a longer password down to 72 bytes', async () => {
      const email = uniqueEmail('long');
      const password = 'p'.repeat(72);
      await register({ email, password }).expect(201);

      await logIn(http, email, password);
      await http
        .post('/auth/login')
        .send({ email, password: `${password}-tail` })
        .expect(401);
    });

    it.each([
      ['no email', { password: PASSWORD }],
      ['no password', { email: 'a@example.com' }],
      ['a null email', { email: null, password: PASSWORD }],
      ['a null password', { email: 'a@example.com', password: null }],
      ['a password that is a number', { email: 'a@example.com', password: 1 }],
    ])('answers 400 for %s', async (_case, body) => {
      await http.post('/auth/login').send(body).expect(400);
    });
  });

  describe('GET /auth/me', () => {
    it('returns the id, the email and the role of the token owner', async () => {
      const user = await signUp(http, 'me');

      const { body } = await http.get('/auth/me').set(user.auth).expect(200);

      expect(body).toEqual({
        id: user.id,
        email: user.email,
        role: 'user',
        createdAt: expect.any(String),
      });
    });

    it('answers 401 without a token', async () => {
      await http.get('/auth/me').expect(401);
    });

    it('answers 401 when the user of a valid token was deleted', async () => {
      const user = await signUp(http, 'deleted');
      await dataSource.query('DELETE FROM users WHERE id = $1', [user.id]);

      // The refresh tokens went with the user: ON DELETE CASCADE.
      expect(await storedTokens(user.id)).toEqual([]);
      await http.get('/auth/me').set(user.auth).expect(401);
    });
  });

  describe('POST /auth/refresh', () => {
    const refresh = (refreshToken: unknown) =>
      http.post('/auth/refresh').send({ refreshToken });

    it('needs no access token and rotates the refresh token', async () => {
      const user = await signUp(http, 'rotate');
      const rowsBefore = await storedTokens(user.id);

      const { body } = await refresh(user.refreshToken).expect(200);

      expect(Object.keys(body).sort()).toEqual(['accessToken', 'refreshToken']);
      expect(body.refreshToken).not.toBe(user.refreshToken);
      await http.get('/auth/me').set(bearer(body.accessToken)).expect(200);

      // The old row is consumed, the new one stored as a hash.
      const hashes = (await storedTokens(user.id)).map((row) => row.token_hash);
      expect(hashes).toHaveLength(rowsBefore.length);
      expect(hashes).not.toContain(sha256(user.refreshToken));
      expect(hashes).toContain(sha256(body.refreshToken));

      // The old token is spent; the new one works exactly once as well.
      const reused = await refresh(user.refreshToken).expect(401);
      expect(reused.body.message).toBe(
        'The refresh token is invalid, expired or already used',
      );
      const next = await refresh(body.refreshToken).expect(200);
      await refresh(body.refreshToken).expect(401);
      await refresh(next.body.refreshToken).expect(200);
    });

    it('lets exactly one of several simultaneous refreshes of one token succeed', async () => {
      const user = await signUp(http, 'race');

      const responses = await Promise.all(
        Array.from({ length: 5 }, () => refresh(user.refreshToken)),
      );

      expect(responses.map((response) => response.status).sort()).toEqual([
        200, 401, 401, 401, 401,
      ]);
      // One login token consumed, one new token issued: still one row.
      const winner = responses.find((response) => response.status === 200)!;
      expect(
        (await storedTokens(user.id)).map((row) => row.token_hash),
      ).toEqual([sha256(winner.body.refreshToken)]);
    });

    it('lets exactly one succeed even when all of them reach the row at once', async () => {
      const user = await signUp(http, 'queue');
      const tokenHash = sha256(user.refreshToken);

      // Another transaction locks the row, so every refresh has to wait for
      // it in the database. A lookup followed by a separate delete would
      // find the row five times here; DELETE ... RETURNING returns it once.
      const locker = dataSource.createQueryRunner();
      await locker.connect();
      await locker.startTransaction();
      await locker.query(
        'SELECT id FROM refresh_tokens WHERE token_hash = $1 FOR UPDATE',
        [tokenHash],
      );

      const pending = Array.from({ length: 5 }, () =>
        refresh(user.refreshToken).then((response) => response),
      );
      const waiting = async (): Promise<number> => {
        const [{ blocked }]: { blocked: number }[] = await dataSource.query(
          `SELECT count(*)::int AS blocked FROM pg_stat_activity
           WHERE datname = current_database() AND wait_event_type = 'Lock'`,
        );
        return blocked;
      };
      let blocked = 0;
      try {
        for (let attempt = 0; attempt < 100 && blocked < 5; attempt += 1) {
          await new Promise((resolve) => setTimeout(resolve, 20));
          blocked = await waiting();
        }
      } finally {
        // Released even if the requests never got there, so nothing hangs.
        await locker.commitTransaction();
        await locker.release();
      }
      const responses = await Promise.all(pending);

      // All five were waiting for the row at the same time.
      expect(blocked).toBe(5);
      expect(responses.map((response) => response.status).sort()).toEqual([
        200, 401, 401, 401, 401,
      ]);
      expect(await storedTokens(user.id)).toHaveLength(1);
    });

    it('answers 401 for an expired refresh token', async () => {
      const user = await signUp(http, 'expired');
      await dataSource.query(
        `UPDATE refresh_tokens SET expires_at = now() - interval '1 second' WHERE user_id = $1`,
        [user.id],
      );

      await refresh(user.refreshToken).expect(401);
    });

    it('answers 401 for an unknown token and for an access token', async () => {
      const user = await signUp(http, 'confused');

      await refresh('no-such-token').expect(401);
      await refresh(user.accessToken).expect(401);
      // Nothing was consumed by the failed attempts.
      await refresh(user.refreshToken).expect(200);
    });

    it('puts the current role into the new access token', async () => {
      const user = await signUp(http, 'promoted');
      await http.get('/bookings').set(user.auth).expect(403);
      await dataSource.query(`UPDATE users SET role = 'admin' WHERE id = $1`, [
        user.id,
      ]);

      const { body } = await refresh(user.refreshToken).expect(200);

      expect(claims(body.accessToken).role).toBe('admin');
      await http.get('/bookings').set(bearer(body.accessToken)).expect(200);
    });

    it.each([
      ['no refreshToken', {}],
      ['a null refreshToken', { refreshToken: null }],
      ['an empty refreshToken', { refreshToken: '' }],
      ['a refreshToken that is a number', { refreshToken: 42 }],
    ])('answers 400 for %s', async (_case, body) => {
      await http.post('/auth/refresh').send(body).expect(400);
    });
  });

  describe('POST /auth/logout', () => {
    let owner: TestUser;
    let other: TestUser;

    beforeAll(async () => {
      owner = await signUp(http, 'owner');
      other = await signUp(http, 'other');
    });

    const logout = (auth: { Authorization: string }, refreshToken: unknown) =>
      http.post('/auth/logout').set(auth).send({ refreshToken });

    it('revokes the refresh token of the caller and only that one', async () => {
      const secondDevice = await logIn(http, owner.email);

      const response = await logout(owner.auth, secondDevice.refreshToken);

      expect(response.status).toBe(204);
      expect(response.text).toBe('');
      await http
        .post('/auth/refresh')
        .send({ refreshToken: secondDevice.refreshToken })
        .expect(401);
      // The first device is still signed in.
      const { body } = await http
        .post('/auth/refresh')
        .send({ refreshToken: owner.refreshToken })
        .expect(200);
      owner = { ...owner, ...body, auth: bearer(body.accessToken) };
    });

    it('answers 404 for the refresh token of another user and leaves it valid', async () => {
      const { body } = await logout(owner.auth, other.refreshToken).expect(404);

      expect(body.message).toBe('Refresh token not found');
      const refreshed = await http
        .post('/auth/refresh')
        .send({ refreshToken: other.refreshToken })
        .expect(200);
      other = { ...other, ...refreshed.body };
    });

    it('answers 404 for an unknown or already revoked refresh token', async () => {
      const device = await logIn(http, owner.email);
      await logout(owner.auth, device.refreshToken).expect(204);

      await logout(owner.auth, device.refreshToken).expect(404);
      await logout(owner.auth, 'no-such-token').expect(404);
    });

    it('answers 401 without a valid access token and revokes nothing', async () => {
      const device = await logIn(http, owner.email);

      await http
        .post('/auth/logout')
        .send({ refreshToken: device.refreshToken })
        .expect(401);
      await logout(bearer('garbage'), device.refreshToken).expect(401);
      // A refresh token is not an access token.
      await logout(bearer(device.refreshToken), device.refreshToken).expect(
        401,
      );

      await logout(owner.auth, device.refreshToken).expect(204);
    });

    it('answers 400 without a refresh token in the body', async () => {
      await http.post('/auth/logout').set(owner.auth).send({}).expect(400);
      await logout(owner.auth, null).expect(400);
    });

    it('leaves the access token valid until it expires', async () => {
      const device = await logIn(http, owner.email);
      await logout(bearer(device.accessToken), device.refreshToken).expect(204);

      // Access tokens are not stored, so they cannot be revoked.
      await http.get('/auth/me').set(bearer(device.accessToken)).expect(200);
    });
  });

  describe('the access token', () => {
    let user: TestUser;

    beforeAll(async () => {
      user = await signUp(http, 'bearer');
    });

    const me = (authorization?: string) => {
      const call = http.get('/auth/me');
      return authorization === undefined
        ? call
        : call.set('Authorization', authorization);
    };

    it('is accepted in the header "Authorization: Bearer <token>"', async () => {
      await me(`Bearer ${user.accessToken}`).expect(200);
      await me(`bearer ${user.accessToken}`).expect(200);
    });

    it.each([
      ['no header', undefined],
      ['an empty header', ''],
      ['the scheme without a token', 'Bearer'],
      ['another scheme', 'Basic dXNlcjpwYXNzd29yZA=='],
      ['garbage', 'Bearer garbage'],
      ['three dots', 'Bearer ...'],
    ])('answers 401 for %s', async (_case, authorization) => {
      const { body } = await me(authorization).expect(401);

      expect(body).toEqual({
        statusCode: 401,
        message: expect.any(String),
        error: 'Unauthorized',
        path: '/auth/me',
        timestamp: expect.any(String),
      });
    });

    it('answers 401 for a token without the Bearer scheme', async () => {
      await me(user.accessToken).expect(401);
    });

    it('answers 401 for an expired token', async () => {
      const expired = await jwtService.signAsync(
        { sub: user.id, role: 'user' },
        { expiresIn: -1 },
      );

      const { body } = await me(`Bearer ${expired}`).expect(401);
      expect(body.message).toBe('The access token has expired');
    });

    it('answers 401 for a token signed with another secret', async () => {
      const forged = await new JwtService().signAsync(
        { sub: user.id, role: 'admin' },
        { secret: 'not-the-secret-of-this-service-at-all' },
      );

      await me(`Bearer ${forged}`).expect(401);
      await http.get('/bookings').set(bearer(forged)).expect(401);
    });

    it('answers 401 for a token whose claims were changed', async () => {
      const [header, , signature] = user.accessToken.split('.');
      const payload = base64url({ ...claims(user.accessToken), role: 'admin' });

      await http
        .get('/bookings')
        .set(bearer(`${header}.${payload}.${signature}`))
        .expect(401);
    });

    it('answers 401 for an unsigned token', async () => {
      const unsigned = `${base64url({ alg: 'none', typ: 'JWT' })}.${base64url({
        sub: user.id,
        role: 'admin',
        exp: Math.floor(Date.now() / 1000) + 600,
      })}.`;

      await me(`Bearer ${unsigned}`).expect(401);
    });

    it('answers 401 for a refresh token used as an access token', async () => {
      await me(`Bearer ${user.refreshToken}`).expect(401);
    });
  });

  describe('the password hash', () => {
    it('never appears in a response', async () => {
      const admin = await signUpAdmin(http, dataSource);
      const email = uniqueEmail('leak');
      const responses = [
        await register({ email, password: PASSWORD }),
        await http.post('/auth/login').send({ email, password: PASSWORD }),
        await http.get('/auth/me').set(admin.auth),
      ];
      const { refreshToken } = responses[1].body as { refreshToken: string };
      responses.push(
        await http.post('/auth/refresh').send({ refreshToken }),
        await http.get('/bookings').set(admin.auth),
        await http.get('/bookings/my').set(admin.auth),
      );

      for (const response of responses) {
        expect(response.status).toBeLessThan(300);
        expect(response.text).not.toMatch(/passwordHash|password_hash|\$2b\$/);
      }
    });
  });
});
