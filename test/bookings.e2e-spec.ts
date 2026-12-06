import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { App } from 'supertest/types';
import { DataSource } from 'typeorm';
import { Http, signUp, signUpAdmin, startApp, TestUser } from './helpers';

const inDays = (days: number): string => {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + days);
  date.setUTCHours(18, 0, 0, 0);
  return date.toISOString();
};

describe('Bookings and their owners (e2e)', () => {
  let app: INestApplication<App>;
  let http: Http;
  let dataSource: DataSource;
  let admin: TestUser;
  let alice: TestUser;
  let bob: TestUser;

  let showingId: string;
  let laterShowingId: string;

  const book = (
    user: TestUser,
    seats: { row: number; seat: number }[],
    showing = showingId,
  ) =>
    http.post(`/showings/${showing}/bookings`).set(user.auth).send({ seats });

  const ownerOf = async (bookingId: string): Promise<string | undefined> => {
    const rows: { user_id: string }[] = await dataSource.query(
      'SELECT user_id FROM bookings WHERE id = $1',
      [bookingId],
    );
    return rows[0]?.user_id;
  };

  beforeAll(async () => {
    ({ app, http, dataSource } = await startApp());
    admin = await signUpAdmin(http, dataSource);
    alice = await signUp(http, 'alice');
    bob = await signUp(http, 'bob');

    const film = await http
      .post('/films')
      .set(admin.auth)
      .send({ title: 'Arrival', durationMinutes: 116, releaseYear: 2016 })
      .expect(201);
    const hall = await http
      .post('/halls')
      .set(admin.auth)
      .send({ name: 'Blue hall', rows: 3, seatsPerRow: 4 })
      .expect(201);
    const showing = await http
      .post('/showings')
      .set(admin.auth)
      .send({
        filmId: film.body.id,
        hallId: hall.body.id,
        startsAt: inDays(1),
        price: 9000,
      })
      .expect(201);
    showingId = showing.body.id;
    const later = await http
      .post('/showings')
      .set(admin.auth)
      .send({
        filmId: film.body.id,
        hallId: hall.body.id,
        startsAt: inDays(3),
        price: 7000,
      })
      .expect(201);
    laterShowingId = later.body.id;
  });

  afterAll(async () => {
    await app.close();
  });

  describe('POST /showings/:id/bookings', () => {
    it('books for the user of the access token', async () => {
      const { body } = await book(alice, [{ row: 1, seat: 1 }]).expect(201);

      expect(body).toEqual({
        id: expect.any(String),
        showingId,
        userId: alice.id,
        seats: [{ row: 1, seat: 1 }],
        totalPrice: 9000,
      });
      expect(await ownerOf(body.id)).toBe(alice.id);
    });

    it('ignores a userId in the body', async () => {
      const { body } = await http
        .post(`/showings/${showingId}/bookings`)
        .set(alice.auth)
        .send({ userId: bob.id, seats: [{ row: 1, seat: 2 }] })
        .expect(201);

      expect(body.userId).toBe(alice.id);
      expect(await ownerOf(body.id)).toBe(alice.id);
    });

    it('answers 401 without a token and books nothing', async () => {
      const [{ before }]: { before: number }[] = await dataSource.query(
        'SELECT count(*)::int AS before FROM bookings',
      );

      await http
        .post(`/showings/${showingId}/bookings`)
        .send({ seats: [{ row: 3, seat: 4 }] })
        .expect(401);

      const [{ after }]: { after: number }[] = await dataSource.query(
        'SELECT count(*)::int AS after FROM bookings',
      );
      expect(after).toBe(before);
    });
  });

  describe('GET /bookings/my', () => {
    it('returns only the bookings of the caller, with their showings', async () => {
      await book(bob, [{ row: 2, seat: 1 }]).expect(201);
      await book(alice, [{ row: 3, seat: 1 }], laterShowingId).expect(201);

      const { body } = await http
        .get('/bookings/my')
        .set(alice.auth)
        .expect(200);

      expect(body).toHaveLength(3);
      expect(
        body.every(
          (booking: { userId: string }) => booking.userId === alice.id,
        ),
      ).toBe(true);
      expect(body[2]).toEqual({
        id: expect.any(String),
        showingId: laterShowingId,
        userId: alice.id,
        seats: [{ row: 3, seat: 1 }],
        totalPrice: 7000,
        showing: {
          id: laterShowingId,
          filmTitle: 'Arrival',
          hallName: 'Blue hall',
          startsAt: inDays(3),
          price: 7000,
        },
      });

      const bobs = await http.get('/bookings/my').set(bob.auth).expect(200);
      expect(bobs.body).toHaveLength(1);
      expect(bobs.body[0].userId).toBe(bob.id);
    });

    it('returns an empty list to a user without bookings', async () => {
      const newcomer = await signUp(http, 'newcomer');

      await http.get('/bookings/my').set(newcomer.auth).expect(200, []);
    });
  });

  describe('GET /bookings', () => {
    it('shows an administrator the bookings of every user', async () => {
      const { body } = await http.get('/bookings').set(admin.auth).expect(200);

      const owners = new Set(body.map((b: { userId: string }) => b.userId));
      expect(owners).toEqual(new Set([alice.id, bob.id]));
    });
  });

  describe('DELETE /bookings/:id', () => {
    let alicesBookingId: string;

    beforeAll(async () => {
      const { body } = await book(alice, [{ row: 2, seat: 4 }]).expect(201);
      alicesBookingId = body.id;
    });

    it('answers 403 to another user and keeps the booking', async () => {
      const { body } = await http
        .delete(`/bookings/${alicesBookingId}`)
        .set(bob.auth)
        .expect(403);

      expect(body.message).toBe(
        `Booking with id ${alicesBookingId} belongs to another user`,
      );
      expect(await ownerOf(alicesBookingId)).toBe(alice.id);
      const seats = await http.get(`/showings/${showingId}/seats`).expect(200);
      expect(seats.body).toContainEqual({ row: 2, seat: 4, isBooked: true });
    });

    it('lets the owner cancel it, then answers 404', async () => {
      await http
        .delete(`/bookings/${alicesBookingId}`)
        .set(alice.auth)
        .expect(204);

      expect(await ownerOf(alicesBookingId)).toBeUndefined();
      await http
        .delete(`/bookings/${alicesBookingId}`)
        .set(alice.auth)
        .expect(404);
    });

    it('lets an administrator cancel the booking of any user', async () => {
      const { body } = await book(bob, [{ row: 3, seat: 3 }]).expect(201);

      await http.delete(`/bookings/${body.id}`).set(admin.auth).expect(204);

      expect(await ownerOf(body.id)).toBeUndefined();
    });

    it('answers 404 for an unknown booking and 400 for a malformed id', async () => {
      await http.delete(`/bookings/${randomUUID()}`).set(bob.auth).expect(404);
      await http.delete('/bookings/42').set(bob.auth).expect(400);
    });
  });
});
