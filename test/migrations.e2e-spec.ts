import { QueryFailedError } from 'typeorm';
import { emptyTestDatabase, testDataSource } from './test-database';

/** The tables of homework 2. */
const CATALOGUE_TABLES = [
  'booking_seats',
  'bookings',
  'films',
  'halls',
  'showings',
];
const APP_TABLES = [...CATALOGUE_TABLES, 'refresh_tokens', 'users'].sort();

type ColumnRow = {
  column_name: string;
  data_type: string;
  is_nullable: string;
  column_default: string | null;
};

describe('Migrations (e2e)', () => {
  /** Tables of the application; TypeORM's own `migrations` table is left out. */
  const tables = async (): Promise<string[]> => {
    const rows: { table_name: string }[] = await testDataSource.query(
      `SELECT table_name FROM information_schema.tables
       WHERE table_schema = 'public' AND table_name <> 'migrations'
       ORDER BY table_name`,
    );
    return rows.map((row) => row.table_name);
  };

  /** "name type [not null] [default ...]" for every column, in table order. */
  const columns = async (table: string): Promise<string[]> => {
    const rows: ColumnRow[] = await testDataSource.query(
      `SELECT column_name, data_type, is_nullable, column_default
       FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = $1
       ORDER BY ordinal_position`,
      [table],
    );
    return rows.map((row) =>
      [
        row.column_name,
        row.data_type,
        row.is_nullable === 'NO' ? 'not null' : 'null',
        row.column_default === null ? '' : `default ${row.column_default}`,
      ]
        .join(' ')
        .trim(),
    );
  };

  const uniqueIndexes = async (table: string): Promise<string[]> => {
    const rows: { indexdef: string }[] = await testDataSource.query(
      `SELECT indexdef FROM pg_indexes
       WHERE schemaname = 'public' AND tablename = $1 AND indexdef LIKE '%UNIQUE%'
       ORDER BY indexname`,
      [table],
    );
    return rows.map((row) => row.indexdef);
  };

  /** The name of the migration that `undoLastMigration()` would revert. */
  const lastMigration = async (): Promise<string> => {
    const [{ name }]: { name: string }[] = await testDataSource.query(
      'SELECT name FROM migrations ORDER BY timestamp DESC LIMIT 1',
    );
    return name.replace(/\d+$/, '');
  };

  const count = async (table: string): Promise<number> => {
    const [{ rows }]: { rows: number }[] = await testDataSource.query(
      `SELECT count(*)::int AS rows FROM "${table}"`,
    );
    return rows;
  };

  beforeAll(async () => {
    await emptyTestDatabase();
    await testDataSource.initialize();
  });

  afterAll(async () => {
    await testDataSource.destroy();
  });

  it('starts from a database without tables', async () => {
    expect(await tables()).toEqual([]);
  });

  it('creates the whole schema from an empty database', async () => {
    const executed = await testDataSource.runMigrations();

    expect(executed.map(({ name }) => name.replace(/\d+$/, ''))).toEqual([
      'CreateFilmsHallsAndShowings',
      'CreateBookingsAndBookingSeats',
      'CreateUsers',
      'CreateRefreshTokens',
      'AddUserIdToBookings',
    ]);
    expect(await tables()).toEqual(APP_TABLES);
    expect(await testDataSource.showMigrations()).toBe(false);
  });

  it('leaves no difference between the schema and the entities', async () => {
    // The queries `migration:generate` would write; none means in sync.
    const pending = await testDataSource.driver.createSchemaBuilder().log();

    expect(pending.upQueries.map(({ query }) => query)).toEqual([]);
  });

  it('gives the columns the described types, defaults and NOT NULL', async () => {
    expect(await columns('films')).toEqual([
      'id uuid not null default gen_random_uuid()',
      'title character varying not null',
      'duration_minutes integer not null',
      'release_year integer not null',
    ]);
    expect(await columns('halls')).toEqual([
      'id uuid not null default gen_random_uuid()',
      'name character varying not null',
      'rows integer not null',
      'seats_per_row integer not null',
    ]);
    expect(await columns('showings')).toEqual([
      'id uuid not null default gen_random_uuid()',
      'film_id uuid not null',
      'hall_id uuid not null',
      'starts_at timestamp with time zone not null',
      'price integer not null',
    ]);
    expect(await columns('bookings')).toEqual([
      'id uuid not null default gen_random_uuid()',
      'showing_id uuid not null',
      'total_price integer not null',
      'created_at timestamp with time zone not null default now()',
      'user_id uuid not null',
    ]);
    expect(await columns('booking_seats')).toEqual([
      'id uuid not null default gen_random_uuid()',
      'booking_id uuid not null',
      'showing_id uuid not null',
      'row integer not null',
      'seat integer not null',
    ]);
    expect(await columns('users')).toEqual([
      'id uuid not null default gen_random_uuid()',
      'email character varying not null',
      'password_hash character varying not null',
      "role character varying not null default 'user'::character varying",
      'created_at timestamp with time zone not null default now()',
    ]);
    expect(await columns('refresh_tokens')).toEqual([
      'id uuid not null default gen_random_uuid()',
      'user_id uuid not null',
      'token_hash character varying not null',
      'expires_at timestamp with time zone not null',
      'created_at timestamp with time zone not null default now()',
    ]);
  });

  it('makes emails, refresh token hashes, hall names and seats unique', async () => {
    expect(await uniqueIndexes('users')).toContainEqual(
      expect.stringMatching(/UNIQUE INDEX .+\(email\)$/),
    );
    expect(await uniqueIndexes('refresh_tokens')).toContainEqual(
      expect.stringMatching(/UNIQUE INDEX .+\(token_hash\)$/),
    );

    const halls = await uniqueIndexes('halls');
    expect(halls.some((index) => index.endsWith('(name)'))).toBe(true);

    const seats = await uniqueIndexes('booking_seats');
    expect(seats).toContainEqual(
      expect.stringMatching(/UNIQUE INDEX .+\(showing_id, "?row"?, seat\)$/),
    );
  });

  it('allows only the roles user and admin', async () => {
    const insert = (role: string) =>
      testDataSource.query(
        `INSERT INTO users (email, password_hash, role) VALUES ($1, 'hash', $2)`,
        [`${role}@example.com`, role],
      );

    await insert('user');
    await insert('admin');
    const failure = insert('root');

    await expect(failure).rejects.toBeInstanceOf(QueryFailedError);
    await expect(failure).rejects.toMatchObject({
      driverError: { code: '23514', constraint: 'CHK_users_role' },
    });
    await testDataSource.query('DELETE FROM users');
  });

  it('declares the foreign keys with the described delete rules', async () => {
    const rows: Record<string, string>[] = await testDataSource.query(
      `SELECT c.conrelid::regclass::text AS "table",
              a.attname AS "column",
              c.confrelid::regclass::text AS "references",
              CASE c.confdeltype WHEN 'c' THEN 'CASCADE' WHEN 'a' THEN 'NO ACTION' ELSE c.confdeltype::text END AS "onDelete"
       FROM pg_constraint c
       JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
       WHERE c.contype = 'f'`,
    );

    expect(rows.map((row) => Object.values(row).join(' ')).sort()).toEqual([
      // Deleting a booking deletes its seats in the database.
      'booking_seats booking_id bookings CASCADE',
      'booking_seats showing_id showings NO ACTION',
      'bookings showing_id showings NO ACTION',
      // A user with bookings cannot be deleted.
      'bookings user_id users NO ACTION',
      // Deleting a user deletes their refresh tokens.
      'refresh_tokens user_id users CASCADE',
      // A film or a hall with showings cannot be deleted, nothing cascades.
      'showings film_id films NO ACTION',
      'showings hall_id halls NO ACTION',
    ]);
  });

  it('drops bookings.user_id when AddUserIdToBookings is reverted', async () => {
    expect(await lastMigration()).toBe('AddUserIdToBookings');

    await testDataSource.undoLastMigration();

    expect(await columns('bookings')).not.toContainEqual(
      expect.stringMatching(/^user_id /),
    );
    expect(await tables()).toEqual(APP_TABLES);
  });

  it('deletes the bookings without an owner when it is applied again', async () => {
    // Data of homework 2: a booking that has no owner yet.
    await testDataSource.query(`
      INSERT INTO films (id, title, duration_minutes, release_year)
        VALUES ('a1000000-0000-4000-8000-000000000001', 'Dune', 166, 2024);
      INSERT INTO halls (id, name, rows, seats_per_row)
        VALUES ('a2000000-0000-4000-8000-000000000001', 'Grand hall', 8, 12);
      INSERT INTO showings (id, film_id, hall_id, starts_at, price)
        VALUES ('a3000000-0000-4000-8000-000000000001',
                'a1000000-0000-4000-8000-000000000001',
                'a2000000-0000-4000-8000-000000000001',
                now() + interval '1 day', 15000);
      INSERT INTO bookings (id, showing_id, total_price)
        VALUES ('a4000000-0000-4000-8000-000000000001',
                'a3000000-0000-4000-8000-000000000001', 15000);
      INSERT INTO booking_seats (booking_id, showing_id, row, seat)
        VALUES ('a4000000-0000-4000-8000-000000000001',
                'a3000000-0000-4000-8000-000000000001', 1, 1);
    `);

    const executed = await testDataSource.runMigrations();

    expect(executed.map(({ name }) => name)).toEqual([
      expect.stringMatching(/^AddUserIdToBookings/),
    ]);
    expect(await count('bookings')).toBe(0);
    expect(await count('booking_seats')).toBe(0);
    // Only the bookings go: the rest of the catalogue stays.
    expect(await count('showings')).toBe(1);
    expect(await columns('bookings')).toContain('user_id uuid not null');
  });

  it('reverts the homework 4 migrations one at a time', async () => {
    await testDataSource.undoLastMigration();
    expect(await columns('bookings')).not.toContainEqual(
      expect.stringMatching(/^user_id /),
    );

    expect(await lastMigration()).toBe('CreateRefreshTokens');
    await testDataSource.undoLastMigration();
    expect(await tables()).toEqual([...CATALOGUE_TABLES, 'users'].sort());

    expect(await lastMigration()).toBe('CreateUsers');
    await testDataSource.undoLastMigration();
    expect(await tables()).toEqual(CATALOGUE_TABLES);
  });

  it('reverts every migration back to an empty database', async () => {
    const [{ applied }]: { applied: number }[] = await testDataSource.query(
      'SELECT count(*)::int AS applied FROM migrations',
    );

    for (let step = 0; step < applied; step += 1) {
      await testDataSource.undoLastMigration();
    }

    expect(applied).toBe(2);
    expect(await tables()).toEqual([]);
  });

  it('applies the migrations again after the revert', async () => {
    await testDataSource.runMigrations();

    expect(await tables()).toEqual(APP_TABLES);
    const pending = await testDataSource.driver.createSchemaBuilder().log();
    expect(pending.upQueries).toEqual([]);
  });
});
