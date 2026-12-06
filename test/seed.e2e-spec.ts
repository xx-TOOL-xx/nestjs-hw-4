import { INestApplication } from '@nestjs/common';
import { compare } from 'bcrypt';
import { execSync } from 'node:child_process';
import { join } from 'node:path';
import { App } from 'supertest/types';
import { createApp, Http, logIn, PASSWORD, signUp } from './helpers';
import { emptyTestDatabase, testDataSource } from './test-database';

const ADMIN_EMAIL = 'seed-admin@example.com';
const ADMIN_PASSWORD = 'seed-admin-password';

type Counts = {
  films: number;
  halls: number;
  showings: number;
  showingDays: number;
  pastShowings: number;
  bookings: number;
  bookingSeats: number;
  users: number;
  admins: number;
};

describe('Seed script (e2e)', () => {
  /** Runs the real command; the test database comes from the environment. */
  const runSeed = (env: Record<string, string> = {}): string =>
    execSync('npm run seed --silent', {
      cwd: join(__dirname, '..'),
      env: { ...process.env, ADMIN_EMAIL, ADMIN_PASSWORD, ...env },
      encoding: 'utf8',
      stdio: 'pipe',
    });

  /** The error output of a run that is expected to fail. */
  const failedSeed = (env: Record<string, string> = {}): string => {
    try {
      runSeed(env);
    } catch (error) {
      return String((error as { stderr: string }).stderr);
    }
    throw new Error('The seed was expected to fail');
  };

  const count = async (): Promise<Counts> => {
    const [counts]: Counts[] = await testDataSource.query(
      `SELECT
         (SELECT count(*)::int FROM films) AS "films",
         (SELECT count(*)::int FROM halls) AS "halls",
         (SELECT count(*)::int FROM showings) AS "showings",
         (SELECT count(DISTINCT (starts_at AT TIME ZONE 'UTC')::date)::int FROM showings) AS "showingDays",
         (SELECT count(*)::int FROM showings WHERE starts_at <= now()) AS "pastShowings",
         (SELECT count(*)::int FROM bookings) AS "bookings",
         (SELECT count(*)::int FROM booking_seats) AS "bookingSeats",
         (SELECT count(*)::int FROM users) AS "users",
         (SELECT count(*)::int FROM users WHERE role = 'admin') AS "admins"`,
    );
    return counts;
  };

  const userRow = async (
    email: string,
  ): Promise<{ id: string; role: string; password_hash: string }> => {
    const [row]: { id: string; role: string; password_hash: string }[] =
      await testDataSource.query(
        'SELECT id, role, password_hash FROM users WHERE email = $1',
        [email],
      );
    return row;
  };

  beforeAll(async () => {
    await emptyTestDatabase();
  });

  afterAll(async () => {
    if (testDataSource.isInitialized) {
      await testDataSource.destroy();
    }
  });

  it('refuses to run before the migrations are applied', () => {
    expect(failedSeed()).toMatch(/npm run migration:run/);
  });

  it('refuses to run without a valid administrator in the environment', async () => {
    await testDataSource.initialize();
    await testDataSource.runMigrations();

    expect(failedSeed({ ADMIN_EMAIL: '' })).toContain('ADMIN_EMAIL');
    expect(failedSeed({ ADMIN_EMAIL: 'not-an-email' })).toContain(
      'ADMIN_EMAIL',
    );
    expect(failedSeed({ ADMIN_PASSWORD: 'short' })).toContain('ADMIN_PASSWORD');
    // Nothing was written.
    expect((await count()).users).toBe(0);
    expect((await count()).films).toBe(0);
  });

  it('fills a freshly migrated database with the data set and the administrator', async () => {
    const output = runSeed();

    expect(output).toContain(`administrator ${ADMIN_EMAIL}: created`);
    expect(output).toContain('Seed finished');
    expect(await count()).toEqual({
      films: 2,
      halls: 2,
      showings: 4,
      // Four showings on four different dates, all of them still ahead.
      showingDays: 4,
      pastShowings: 0,
      bookings: 1,
      bookingSeats: 2,
      users: 1,
      admins: 1,
    });

    const admin = await userRow(ADMIN_EMAIL);
    expect(admin.role).toBe('admin');
    expect(admin.password_hash).toMatch(/^\$2b\$10\$/);
    await expect(compare(ADMIN_PASSWORD, admin.password_hash)).resolves.toBe(
      true,
    );

    const [booking]: { total_price: number; price: number; user_id: string }[] =
      await testDataSource.query(
        `SELECT b.total_price, s.price, b.user_id FROM bookings b
         JOIN showings s ON s.id = b.showing_id`,
      );
    expect(booking.total_price).toBe(booking.price * 2);
    expect(booking.user_id).toBe(admin.id);
  });

  it('creates no duplicates when it is run again', async () => {
    const before = await count();
    const { password_hash: hashBefore } = await userRow(ADMIN_EMAIL);

    const output = runSeed();

    expect(output).toContain(`administrator ${ADMIN_EMAIL}: already in place`);
    expect(output).toContain('films: 0 inserted, 2 already in place');
    expect(await count()).toEqual(before);
    expect((await userRow(ADMIN_EMAIL)).password_hash).toBe(hashBefore);
  });

  describe('the administrator', () => {
    let app: INestApplication<App>;
    let http: Http;

    beforeAll(async () => {
      ({ app, http } = await createApp());
    });

    afterAll(async () => {
      await app.close();
    });

    it('logs in with the password from the environment and manages the cinema', async () => {
      const { accessToken } = await logIn(http, ADMIN_EMAIL, ADMIN_PASSWORD);
      const auth = { Authorization: `Bearer ${accessToken}` };

      const me = await http.get('/auth/me').set(auth).expect(200);
      expect(me.body).toMatchObject({ email: ADMIN_EMAIL, role: 'admin' });

      const bookings = await http.get('/bookings').set(auth).expect(200);
      expect(bookings.body).toHaveLength(1);
      await http.get('/bookings/my').set(auth).expect(200);
      await http
        .post('/films')
        .set(auth)
        .send({ title: 'Seeded admin', durationMinutes: 90, releaseYear: 2020 })
        .expect(201);
    });

    it('takes over an account that registered the email before the seed', async () => {
      const early = await signUp(http, 'early');

      const output = runSeed({ ADMIN_EMAIL: early.email });

      expect(output).toContain(
        `administrator ${early.email}: role and password set from the environment, sessions revoked`,
      );
      expect((await userRow(early.email)).role).toBe('admin');
      // The password chosen at registration no longer works, nor its session.
      await http
        .post('/auth/login')
        .send({ email: early.email, password: PASSWORD })
        .expect(401);
      await http
        .post('/auth/refresh')
        .send({ refreshToken: early.refreshToken })
        .expect(401);
      const { accessToken } = await logIn(http, early.email, ADMIN_PASSWORD);
      await http
        .get('/bookings')
        .set('Authorization', `Bearer ${accessToken}`)
        .expect(200);
    });
  });
});
