import { EntityManager, EntityTarget, ObjectLiteral } from 'typeorm';
import { RefreshToken } from './auth/entities/refresh-token.entity';
import { hashPassword, verifyPassword } from './auth/password';
import { BookingSeat } from './bookings/entities/booking-seat.entity';
import { Booking } from './bookings/entities/booking.entity';
import { SeedVariables, validateWith } from './config/environment-variables';
import dataSource from './data-source';
import { Film } from './films/entities/film.entity';
import { Hall } from './halls/entities/hall.entity';
import { Showing } from './showings/entities/showing.entity';
import { User } from './users/entities/user.entity';
import { Role } from './users/role.enum';
import { normalizeEmail } from './users/users.service';

/**
 * Fills the database with a small data set for checking the API by hand and
 * creates the administrator from ADMIN_EMAIL and ADMIN_PASSWORD.
 * Run it after the migrations: `npm run seed`.
 *
 * Every sample row has a fixed id and is inserted with ON CONFLICT DO
 * NOTHING, so running the script again finds the rows in place and adds
 * nothing. The administrator is looked up by email, so it is not duplicated
 * either.
 */

/** A moment `days` days from now, at the given UTC hour. */
const inDays = (days: number, hourUtc: number): Date => {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + days);
  date.setUTCHours(hourUtc, 0, 0, 0);
  return date;
};

const dune = {
  id: 'a1000000-0000-4000-8000-000000000001',
  title: 'Dune: Part Two',
  durationMinutes: 166,
  releaseYear: 2024,
};
const arrival = {
  id: 'a1000000-0000-4000-8000-000000000002',
  title: 'Arrival',
  durationMinutes: 116,
  releaseYear: 2016,
};

const grandHall = {
  id: 'a2000000-0000-4000-8000-000000000001',
  name: 'Grand hall',
  rows: 8,
  seatsPerRow: 12,
};
const smallHall = {
  id: 'a2000000-0000-4000-8000-000000000002',
  name: 'Small hall',
  rows: 3,
  seatsPerRow: 5,
};

/** Four showings, each on its own day, starting tomorrow. */
const showings = [
  {
    id: 'a3000000-0000-4000-8000-000000000001',
    filmId: dune.id,
    hallId: grandHall.id,
    startsAt: inDays(1, 18),
    price: 15000,
  },
  {
    id: 'a3000000-0000-4000-8000-000000000002',
    filmId: arrival.id,
    hallId: smallHall.id,
    startsAt: inDays(2, 16),
    price: 9000,
  },
  {
    id: 'a3000000-0000-4000-8000-000000000003',
    filmId: dune.id,
    hallId: smallHall.id,
    startsAt: inDays(3, 20),
    price: 12500,
  },
  {
    id: 'a3000000-0000-4000-8000-000000000004',
    filmId: arrival.id,
    hallId: grandHall.id,
    startsAt: inDays(4, 12),
    price: 8000,
  },
];

/** Two neighbouring seats on the first showing. */
const bookedShowing = showings[0];
const bookedSeats = [
  { id: 'a5000000-0000-4000-8000-000000000001', row: 4, seat: 6 },
  { id: 'a5000000-0000-4000-8000-000000000002', row: 4, seat: 7 },
];
const booking = {
  id: 'a4000000-0000-4000-8000-000000000001',
  showingId: bookedShowing.id,
  totalPrice: bookedShowing.price * bookedSeats.length,
};
const bookingSeats = bookedSeats.map((seat) => ({
  ...seat,
  bookingId: booking.id,
  showingId: booking.showingId,
}));

/** Inserts the rows that are not in the table yet and reports the outcome. */
async function insertMissing<Entity extends ObjectLiteral>(
  manager: EntityManager,
  entity: EntityTarget<Entity>,
  label: string,
  rows: Partial<Entity>[],
): Promise<void> {
  const result = await manager
    .createQueryBuilder()
    .insert()
    .into(entity)
    .values(rows)
    .orIgnore()
    .returning('id')
    .execute();

  const inserted = (result.raw as unknown[]).length;
  console.log(
    `${label}: ${inserted} inserted, ${rows.length - inserted} already in place`,
  );
}

/**
 * Makes sure the user ADMIN_EMAIL exists, has the role admin and the
 * password ADMIN_PASSWORD, and returns its id.
 *
 * If somebody registered that email through the API before the seed ran,
 * the account is taken over: it gets the role admin and the password from
 * .env, and its refresh tokens are revoked, so whoever chose the old
 * password cannot keep a session with the new role.
 */
async function ensureAdministrator(
  manager: EntityManager,
  env: SeedVariables,
): Promise<string> {
  const email = normalizeEmail(env.ADMIN_EMAIL);
  const existing = await manager.findOneBy(User, { email });

  if (existing === null) {
    const result = await manager
      .createQueryBuilder()
      .insert()
      .into(User)
      .values({
        email,
        passwordHash: await hashPassword(env.ADMIN_PASSWORD),
        role: Role.Admin,
      })
      .returning('id')
      .execute();
    console.log(`administrator ${email}: created`);
    return (result.raw as { id: string }[])[0].id;
  }

  const upToDate =
    existing.role === Role.Admin &&
    (await verifyPassword(env.ADMIN_PASSWORD, existing.passwordHash));
  if (upToDate) {
    console.log(`administrator ${email}: already in place`);
    return existing.id;
  }

  await manager.update(User, existing.id, {
    role: Role.Admin,
    passwordHash: await hashPassword(env.ADMIN_PASSWORD),
  });
  await manager.delete(RefreshToken, { userId: existing.id });
  console.log(
    `administrator ${email}: role and password set from the environment, sessions revoked`,
  );
  return existing.id;
}

async function seed(): Promise<void> {
  // Checked before connecting: a missing variable stops the script at once.
  const env = validateWith(SeedVariables, process.env);

  await dataSource.initialize();
  try {
    if (await dataSource.showMigrations()) {
      throw new Error(
        'The schema is not up to date. Apply the migrations first: npm run migration:run',
      );
    }

    // One transaction: the data set appears as a whole or not at all.
    await dataSource.transaction(async (manager) => {
      const adminId = await ensureAdministrator(manager, env);
      await insertMissing(manager, Film, 'films', [dune, arrival]);
      await insertMissing(manager, Hall, 'halls', [grandHall, smallHall]);
      await insertMissing(manager, Showing, 'showings', showings);
      // The sample booking belongs to the administrator.
      await insertMissing(manager, Booking, 'bookings', [
        { ...booking, userId: adminId },
      ]);
      await insertMissing(manager, BookingSeat, 'booking seats', bookingSeats);
    });
    console.log('Seed finished');
  } finally {
    await dataSource.destroy();
  }
}

seed().catch((error: unknown) => {
  console.error('Seed failed:', error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
