# Cinema Booking API

Homework 4 for the "Back-end development with Node.js (NestJS)" course: a REST
service for a cinema that manages films, halls, showings and seat bookings, now
with users, authentication and authorization.

It continues homework 2, the PostgreSQL and TypeORM version (homework 3 moved
to MongoDB and stays in its own repository). Visitors register, log in and book
seats under their own name; they see and cancel their own bookings and cannot
touch anybody else's. Films, halls and the schedule are managed by
administrators only. Access is controlled by a pair of tokens: a short-lived
JWT access token and a long-lived refresh token that is rotated on every use.

## Requirements

- Node.js 22.13 or newer
- npm
- Docker with Docker Compose

## Getting started

```bash
# 1. Install the dependencies
npm install

# 2. Create the .env file (see "Environment variables" below)
cp .env.example .env

# 3. Start PostgreSQL with Docker Compose and wait until it accepts connections
docker compose up -d --wait

# 4. Apply the migrations: they create the whole schema in the empty database
npm run migration:run

# 5. Fill the database with sample data and create the administrator
#    from ADMIN_EMAIL and ADMIN_PASSWORD
npm run seed

# 6. Run the application in development mode
npm run start:dev
```

The API listens on `http://localhost:3000` and the Swagger UI is available at
`http://localhost:3000/docs`. Log in as the administrator with the email and
the password from `.env` (`admin@example.com` / `change-me-admin-password` in
`.env.example`), or register a user with `POST /auth/register`.

## Environment variables

The variables are kept in the `.env` file. Example with sample values, the same
ones as in `.env.example`:

```dotenv
# HTTP server
PORT=3000

# PostgreSQL connection
DB_HOST=localhost
DB_PORT=55433
DB_USER=cinema
DB_PASSWORD=cinema
DB_NAME=cinema

# Access tokens
JWT_ACCESS_SECRET=replace-me-with-a-random-string-of-at-least-32-characters
JWT_ACCESS_TTL_MINUTES=15
REFRESH_TOKEN_TTL_DAYS=7

# The administrator created by `npm run seed`
ADMIN_EMAIL=admin@example.com
ADMIN_PASSWORD=change-me-admin-password
```

| Variable                 | Required          | Purpose                                                             |
| ------------------------ | ----------------- | ------------------------------------------------------------------- |
| `PORT`                   | no                | Port the HTTP server listens on, `3000` by default                  |
| `DB_HOST`                | yes               | Host of the PostgreSQL server                                       |
| `DB_PORT`                | yes               | Port of the PostgreSQL server, published by Docker Compose          |
| `DB_USER`                | yes               | Database user, created by the container on first start              |
| `DB_PASSWORD`            | yes               | Password of that user                                               |
| `DB_NAME`                | yes               | Database name, created by the container on first start              |
| `JWT_ACCESS_SECRET`      | yes               | Secret that signs the access tokens (HS256), at least 32 characters |
| `JWT_ACCESS_TTL_MINUTES` | yes               | Lifetime of an access token in minutes, from 1 to 60                |
| `REFRESH_TOKEN_TTL_DAYS` | yes               | Lifetime of a refresh token in days, from 1 to 90                   |
| `ADMIN_EMAIL`            | for the seed only | Email of the administrator that `npm run seed` creates              |
| `ADMIN_PASSWORD`         | for the seed only | Password of that administrator, at least 8 characters               |

The secret and the administrator's password in `.env.example` are
placeholders. Generate a secret of your own, for example:

```bash
node -e "console.log(require('node:crypto').randomBytes(48).toString('base64url'))"
```

The application reads the file through `ConfigModule` and validates it on
startup with a class described by `class-validator` decorators
(`src/config/environment-variables.ts`). If a variable is missing or malformed,
for example the secret is shorter than 32 characters or a lifetime is out of
range, the application does not start and prints which variable is wrong.
Services get the values from `ConfigService`, never from `process.env`. The
TypeORM CLI needs only the `DB_*` variables, and the seed script additionally
requires `ADMIN_EMAIL` and `ADMIN_PASSWORD`; both are checked by classes from
the same file.

Docker Compose reads the same `.env` file, so one set of values configures both
the container and the application. If port 55433 is already taken on your
machine, change `DB_PORT` before starting the container.

## Database

### Docker Compose

```bash
docker compose up -d --wait   # start PostgreSQL 18 in the background
docker compose ps             # check that the container is healthy
docker compose stop           # stop it, the data stays in a named volume
docker compose down -v        # remove it and delete the data
```

The Compose project is called `nestjs-hw-4` and its container
`nestjs-hw-4-db`. PostgreSQL is published on the loopback interface only.

### Migrations

The schema is created only by the migrations in `src/migrations`;
`synchronize` is turned off. The TypeORM CLI uses its own data source file,
`src/data-source.ts`.

```bash
npm run migration:run       # apply every migration that is not applied yet
npm run migration:revert    # undo the last applied migration
npm run migration:show      # list the migrations and their state
npm run migration:generate -- src/migrations/Name   # after changing an entity
```

| Migration                       | What it does                                                         |
| ------------------------------- | -------------------------------------------------------------------- |
| `CreateFilmsHallsAndShowings`   | homework 2                                                           |
| `CreateBookingsAndBookingSeats` | homework 2                                                           |
| `CreateUsers`                   | the `users` table                                                    |
| `CreateRefreshTokens`           | the `refresh_tokens` table                                           |
| `AddUserIdToBookings`           | deletes the existing bookings, then adds `bookings.user_id` NOT NULL |

Every migration has a `down` method that undoes its `up`, so reverting all of
them returns the database to its empty state. `AddUserIdToBookings` deletes the
bookings made before it, because the new column is required and those bookings
have no owner to put there; the task treats the database before homework 4 as
a development database. Its `down` drops the column again (the deleted
bookings do not come back). An applied migration is never edited: a change of
the schema is a new migration.

| Table            | Columns                                                                 | Notes                                                                                             |
| ---------------- | ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `films`          | `id`, `title`, `duration_minutes`, `release_year`                       |                                                                                                   |
| `halls`          | `id`, `name`, `rows`, `seats_per_row`                                   | `name` is unique                                                                                  |
| `showings`       | `id`, `film_id`, `hall_id`, `starts_at` (timestamptz), `price`          | foreign keys to `films` and `halls`                                                               |
| `bookings`       | `id`, `showing_id`, `total_price`, `created_at`, `user_id`              | foreign keys to `showings` and `users`; index on `user_id`                                        |
| `booking_seats`  | `id`, `booking_id`, `showing_id`, `row`, `seat`                         | unique index on (`showing_id`, `row`, `seat`); `booking_id` is `ON DELETE CASCADE`                |
| `users`          | `id`, `email`, `password_hash`, `role`, `created_at`                    | `email` is unique; `role` is `user` (default) or `admin`, enforced by the check `CHK_users_role`  |
| `refresh_tokens` | `id`, `user_id`, `token_hash`, `expires_at` (timestamptz), `created_at` | `token_hash` is unique; `user_id` is `ON DELETE CASCADE`, so deleting a user deletes their tokens |

Every `id` is a `uuid` with the default `gen_random_uuid()`
(`uuidExtension: 'pgcrypto'`). `bookings.user_id` is `ON DELETE NO ACTION`: a
booking is a record of a sale, so a user with bookings cannot be deleted.

### Seed

```bash
npm run seed
```

`src/seed.ts` creates the administrator `ADMIN_EMAIL` with the password
`ADMIN_PASSWORD`, and adds two films, two halls, four showings on four
different days (starting tomorrow) and one booking of two seats that belongs to
the administrator. Run it after the migrations; it refuses to run on a schema
that is not up to date, and without valid `ADMIN_EMAIL` and `ADMIN_PASSWORD`.
The sample rows have fixed ids and are inserted with `ON CONFLICT DO NOTHING`,
and the administrator is looked up by email, so a second run creates no
duplicates.

## Creating an administrator

Nobody can become an administrator through the API: registration always
creates the role `user`, and a `role` field in the body is ignored. There are
two ways to create one.

**The first administrator: the seed.** Put the email and the password into
`.env` and run the seed:

```dotenv
ADMIN_EMAIL=admin@example.com
ADMIN_PASSWORD=a-long-password-of-your-own
```

```bash
npm run seed
```

The output says `administrator admin@example.com: created`. Log in with
`POST /auth/login` using that email and password. If the email was already
registered through the API before the seed ran, the seed takes the account
over: it sets the role `admin` and the password from `.env` and revokes the
refresh tokens of the account, so whoever chose the old password keeps no
session. The password is stored as a bcrypt hash, like any other.

**More administrators: promote a registered user.** Let the person register
with `POST /auth/register`, then change the role in the database:

```bash
docker compose exec db psql -U cinema -d cinema \
  -c "UPDATE users SET role = 'admin' WHERE email = 'colleague@example.com'"
```

The role is part of the access token, so the new role takes effect with the
next token: after the next `POST /auth/login` or `POST /auth/refresh`. The
same `UPDATE` with `role = 'user'` takes the role away; tokens issued before
stay valid until they expire (`JWT_ACCESS_TTL_MINUTES`).

## Authentication

### The pair of tokens

`POST /auth/login` checks the email and the password and returns two tokens:

```json
{
  "accessToken": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
  "refreshToken": "kq2b6nV8Yx0y7Jf3m9rWl1sQe5tHc4uZ0pAoDiGjBvE"
}
```

- The **access token** is a JWT signed with `JWT_ACCESS_SECRET` (HS256). Its
  payload holds the user id in the standard `sub` claim and the `role`. It
  lives `JWT_ACCESS_TTL_MINUTES` minutes and is sent with every protected
  request as `Authorization: Bearer <accessToken>`. It is not stored anywhere:
  the server checks its signature and its expiry, and nothing else, so it
  cannot be revoked and stays valid until it expires, even after a logout.
- The **refresh token** is not a JWT but 32 random bytes (`node:crypto`),
  encoded as a 43-character base64url string. It lives `REFRESH_TOKEN_TTL_DAYS`
  days and serves one purpose: `POST /auth/refresh` exchanges it for a new
  pair. Because it lives long, the server keeps it in the database, one row
  per login, and can revoke it: `POST /auth/logout` deletes it. A user logged
  in on several devices has several rows.

A wrong email and a wrong password are answered with the same 401 and the same
message, `Invalid email or password`. When the email is unknown, the password
is still compared against a dummy bcrypt hash, so the response time does not
tell whether an account exists either.

### Rotation by atomic consumption

Every refresh token works once. `POST /auth/refresh` consumes it with a single
query:

```sql
DELETE FROM refresh_tokens
WHERE token_hash = $1 AND expires_at > $2
RETURNING user_id
```

If the query returns a row, the token was valid and is gone; the service reads
the user (the role may have changed since the last login) and issues a new
pair. If it returns nothing, the token is unknown, expired or already used,
and the answer is 401. One empty result covers all three, with no separate
lookup.

Why one query and not "find the token, then delete it": between a separate
`SELECT` and `DELETE`, two requests with the same token could both find it and
both get a new pair, so a stolen token could be used in parallel with the real
one. With `DELETE ... RETURNING`, PostgreSQL locks the row: the second request
waits for the first, finds the row deleted and gets no row back. The e2e tests
check this: of five simultaneous refreshes with one token exactly one gets 200,
also when all five are held up on a lock of that row at the same time.

The consumption and the insert of the new token run in one transaction, so if
issuing the new pair fails, the old token is still there and the client can
try again. Expired tokens of a user are cleaned up whenever that user gets a
new pair.

### What is hashed and how

- **Passwords: bcrypt, cost 10**, in `users.password_hash`. People choose
  guessable passwords, so the hash must be slow and salted: a leaked table
  then costs an attacker a lot of work for every guess, and two equal
  passwords get different hashes. bcrypt uses only the first 72 bytes of a
  password, so registration refuses longer passwords (400), and login never
  accepts a longer string that shares those 72 bytes.
- **Refresh tokens: SHA-256**, as a hex digest in `refresh_tokens.token_hash`.
  The hash must be deterministic: the same token always gives the same hash,
  so the database can find and delete the row by the hash in the one query
  above. A salted bcrypt hash differs every time and could not be looked up.
  A fast hash is safe here because the token is 256 random bits, which nobody
  can guess, unlike a password. A copy of the table gives no usable token.
- **Access tokens** are not stored at all: they are checked by their
  signature.

The password never reaches the database, a log or a response. The password
hash never reaches a response either: `User.passwordHash` is marked
`@Exclude()`, and the global `ClassSerializerInterceptor` applies that to every
`User` instance a handler returns. Class-transformer decorators work on class
instances only, so every service returns entity or DTO instances, never object
literals.

### Guards and decorators

Passport is not used; the checks are two guards of our own.

- **`AccessTokenGuard`** (`src/auth/guards/access-token.guard.ts`) implements
  `CanActivate` and is registered globally with `APP_GUARD`, so every route
  needs an access token unless it is marked **`@Public()`**. A new route is
  therefore protected by default. The guard reads the `Authorization` header,
  verifies the JWT (only HS256 is accepted, never `none`), checks that the
  claims hold a UUID and a known role, and puts `{ id, role }` on the request.
  A missing header, another scheme, a malformed or tampered token, a wrong
  signature and an expired token are all 401.
- **`RolesGuard`** (`src/auth/guards/roles.guard.ts`) checks the role required
  by **`@Roles(Role.Admin)`**. That decorator also attaches the guard to the
  route, so it always runs after the global guard: no token is 401, the token
  of a user is 403. The role comes from the token, so no query is needed.
- **`@CurrentUser()`** is a parameter decorator that hands the user of the
  token to a handler: `create(@CurrentUser() user: AuthUser, ...)`. Handlers
  never read `@Req()`.
- **The owner of a booking** is checked in `BookingsService.remove()`, not in a
  guard, because it takes a database query: a user cancels only own bookings
  (403 otherwise), an administrator cancels any.

For Swagger, `@ApiAccessToken()` adds the lock icon (`@ApiBearerAuth()`) and
the 401 response to a route, and `@Roles()` adds both plus the 403. The e2e
tests compare the Swagger document with the API: every route that answers 401
without a token has the lock, and every route with the lock answers 401.

### Who may call what

| Access                  | Routes                                                                                                                                                                                                         |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Everyone, without token | `POST /auth/register`, `POST /auth/login`, `POST /auth/refresh`, `GET /films`, `GET /films/:id`, `GET /halls`, `GET /halls/:id`, `GET /showings`, `GET /showings/:id`, `GET /showings/:id/seats`               |
| Administrators only     | `POST /films`, `PATCH /films/:id`, `DELETE /films/:id`, `POST /halls`, `DELETE /halls/:id`, `POST /showings`, `GET /bookings`, `GET /showings/:id/bookings`; without a token 401, with the token of a user 403 |
| Any signed-in user      | `POST /showings/:id/bookings`, `DELETE /bookings/:id`, `GET /bookings/my`, `POST /auth/logout`, `GET /auth/me`; without a token 401                                                                            |

The guard runs before validation, so a protected route answers 401 or 403
before it looks at the body or the id. A public route ignores the
`Authorization` header altogether.

## Trying the API

`requests.http` in the repository root holds a request for every route and for
every error described in the task. Open it in VS Code with the
[REST Client](https://marketplace.visualstudio.com/items?itemName=humao.rest-client)
extension and send the requests from top to bottom, after the migrations and
the seed. The file registers two users with random emails, logs them and the
seeded administrator in, and sends each request with the token its route
needs. Identifiers and tokens come from the responses of earlier requests and
dates are generated relative to the current time, so nothing has to be typed
in by hand. If your `.env` has another administrator than `.env.example`,
change `@adminEmail` and `@adminPassword` at the top of the file. The file
works on a freshly seeded database and can be run again on the same one.

In the Swagger UI, log in with `POST /auth/login`, press "Authorize" and paste
the `accessToken`; the routes with a lock then send it.

## Routes

| Method   | Path                     | Access | Success | Errors                  |
| -------- | ------------------------ | ------ | ------- | ----------------------- |
| `POST`   | `/auth/register`         | public | 201     | 400, 409                |
| `POST`   | `/auth/login`            | public | 200     | 400, 401                |
| `POST`   | `/auth/refresh`          | public | 200     | 400, 401                |
| `POST`   | `/auth/logout`           | user   | 204     | 400, 401, 404           |
| `GET`    | `/auth/me`               | user   | 200     | 401                     |
| `POST`   | `/films`                 | admin  | 201     | 400, 401, 403           |
| `GET`    | `/films`                 | public | 200     |                         |
| `GET`    | `/films/:id`             | public | 200     | 400, 404                |
| `PATCH`  | `/films/:id`             | admin  | 200     | 400, 401, 403, 404      |
| `DELETE` | `/films/:id`             | admin  | 204     | 400, 401, 403, 404, 409 |
| `POST`   | `/halls`                 | admin  | 201     | 400, 401, 403, 409      |
| `GET`    | `/halls`                 | public | 200     |                         |
| `GET`    | `/halls/:id`             | public | 200     | 400, 404                |
| `DELETE` | `/halls/:id`             | admin  | 204     | 400, 401, 403, 404, 409 |
| `POST`   | `/showings`              | admin  | 201     | 400, 401, 403           |
| `GET`    | `/showings`              | public | 200     | 400                     |
| `GET`    | `/showings/:id`          | public | 200     | 400, 404                |
| `GET`    | `/showings/:id/seats`    | public | 200     | 400, 404                |
| `POST`   | `/showings/:id/bookings` | user   | 201     | 400, 401, 404, 409      |
| `GET`    | `/showings/:id/bookings` | admin  | 200     | 400, 401, 403, 404      |
| `GET`    | `/bookings`              | admin  | 200     | 401, 403                |
| `GET`    | `/bookings/my`           | user   | 200     | 401                     |
| `DELETE` | `/bookings/:id`          | user   | 204     | 400, 401, 403, 404      |

"user" means any signed-in user, administrators included. Every `:id` is a
UUID. A value that is not a UUID is answered with 400, because no record can
have such an identifier.

### Authentication routes

| Route                 | Body                | Answer                                                                             |
| --------------------- | ------------------- | ---------------------------------------------------------------------------------- |
| `POST /auth/register` | `email`, `password` | the user: `id`, `email`, `role` (always `user`), `createdAt`; no password, no hash |
| `POST /auth/login`    | `email`, `password` | `accessToken`, `refreshToken`                                                      |
| `POST /auth/refresh`  | `refreshToken`      | a new `accessToken` and `refreshToken`; the one sent is no longer valid            |
| `POST /auth/logout`   | `refreshToken`      | 204 with an empty body; 404 if the token does not exist or belongs to another user |
| `GET /auth/me`        |                     | the current user: `id`, `email`, `role`, `createdAt`                               |

The email must be a valid address and is stored in lower case, so
`Viewer@Example.com` and `viewer@example.com` are one account (409 for the
second registration). The password needs at least 8 characters and may have
at most 72 bytes, the length bcrypt can hash.

### Bookings

A booking belongs to the user of the access token that made it; a `userId` in
the body of `POST /showings/:id/bookings` is ignored. Every booking response
carries the `userId` of its owner. `GET /bookings/my` returns the bookings of
the caller, each with the showing it is for:

```json
[
  {
    "id": "8f0c2c43-6d3e-4f0a-9a7f-1b1c2d3e4f50",
    "showingId": "a3000000-0000-4000-8000-000000000001",
    "userId": "5b6f1f0e-2a4c-4f8e-9d3b-7c1a2b3c4d5e",
    "seats": [
      { "row": 4, "seat": 6 },
      { "row": 4, "seat": 7 }
    ],
    "totalPrice": 30000,
    "showing": {
      "id": "a3000000-0000-4000-8000-000000000001",
      "filmTitle": "Dune: Part Two",
      "hallName": "Grand hall",
      "startsAt": "2030-05-01T18:00:00.000Z",
      "price": 15000
    }
  }
]
```

`DELETE /bookings/:id`: a user cancels only own bookings, the booking of
another user is 403; an administrator cancels any booking. A booking that
does not exist is 404.

### `GET /showings`

All query parameters are optional.

| Parameter | Values                | Default | Meaning                                        |
| --------- | --------------------- | ------- | ---------------------------------------------- |
| `filmId`  | UUID                  |         | Only the showings of this film                 |
| `date`    | `YYYY-MM-DD`          |         | Only the showings that start on this day (UTC) |
| `page`    | integer, 1 or more    | `1`     | Page number                                    |
| `limit`   | integer from 1 to 100 | `20`    | Number of showings on a page                   |
| `sort`    | `asc` or `desc`       | `asc`   | Order by start time                            |

```json
{
  "items": [
    {
      "id": "a3000000-0000-4000-8000-000000000001",
      "filmTitle": "Dune: Part Two",
      "hallName": "Grand hall",
      "startsAt": "2030-05-01T18:00:00.000Z",
      "price": 15000
    }
  ],
  "total": 4,
  "page": 1,
  "limit": 20
}
```

`total` is the number of showings that match the filters on all pages. The
query is built with the TypeORM Query Builder: the filters become `WHERE`, the
order becomes `ORDER BY` and the page becomes `LIMIT` / `OFFSET`, so the
application never loads the whole table to cut a page out of it.

### Errors

A global exception filter (`src/common/filters/global-exception.filter.ts`)
gives every error response the same structure:

```json
{
  "statusCode": 403,
  "message": "Only the admin role may do this",
  "error": "Forbidden",
  "path": "/films",
  "timestamp": "2030-05-01T18:00:00.000Z"
}
```

`message` is a string, or a list of strings when the request fails validation
(one entry per broken rule). An unexpected failure is logged and answered with
a generic 500 in the same structure, so database error texts never reach the
client. The 401 messages:

| Situation                                           | `message`                                                               |
| --------------------------------------------------- | ----------------------------------------------------------------------- |
| No `Authorization` header, or not `Bearer <token>`  | `Missing access token: send the header "Authorization: Bearer <token>"` |
| Not a JWT, wrong signature, changed or wrong claims | `Invalid access token`                                                  |
| Expired access token                                | `The access token has expired`                                          |
| Wrong email or wrong password                       | `Invalid email or password`                                             |
| Unknown, expired or used refresh token              | `The refresh token is invalid, expired or already used`                 |

## Project structure

```
docker-compose.yml          PostgreSQL for local development
requests.http               a request for every route and every error
src/
├── main.ts                 entry point, starts the server
├── app.setup.ts            global ValidationPipe, serializer, exception filter, Swagger
├── app.module.ts           ConfigModule, TypeORM connection, domain modules
├── data-source.ts          connection for the TypeORM CLI and the seed script
├── seed.ts                 sample data and the administrator, `npm run seed`
├── config/                 validated environment variables
├── common/                 exception filter, error DTO, PostgreSQL helpers
├── migrations/             everything needed to build the schema from scratch
├── auth/                   routes, token pair, refresh tokens, guards, decorators
├── users/                  the user entity, roles, UsersService
├── films/                  films: controller, service, DTOs, entity
├── halls/                  halls and the seat list computed from their size
├── showings/               showings, paginated and filtered schedule
└── bookings/               bookings, their owners, seats and the seat map
test/                       e2e tests: API, auth, access, ownership, migrations, seed
```

Every module keeps its TypeORM entities in its own `entities` folder and gets
its repositories through `TypeOrmModule.forFeature()`.

### Module dependencies

Modules talk to each other only through exported services, and the
dependencies point one way:

```
auth ──────> users

bookings ──> showings ──> films
    │            └──────> halls
    └───────────────────> halls
```

The other modules do not import `AuthModule`: the access token guard is
global, and the decorators (`@Public()`, `@Roles()`, `@CurrentUser()`) are
plain functions. `BookingsService` gets the current user from the controller
as an argument.

Films and halls know nothing about showings, yet a film or a hall must not be
deleted while a showing refers to it. The foreign keys `showings.film_id` and
`showings.hall_id` are `ON DELETE NO ACTION`, so PostgreSQL rejects such a
delete with a foreign key violation, and `FilmsService` / `HallsService` turn
that rejection into 409 with the reason.

### Entities and relations

| Relation                     | Declared as                                                                                |
| ---------------------------- | ------------------------------------------------------------------------------------------ |
| film has many showings       | `Showing.film` (`@ManyToOne`, required) / `Film.showings`                                  |
| hall has many showings       | `Showing.hall` (`@ManyToOne`, required) / `Hall.showings`                                  |
| showing has many bookings    | `Booking.showing` (`@ManyToOne`, required) / `Showing.bookings`                            |
| booking has many seats       | `BookingSeat.booking` (`@ManyToOne`, required, `onDelete: 'CASCADE'`) / `Booking.seats`    |
| seat belongs to a showing    | `BookingSeat.showing` (`@ManyToOne`, required)                                             |
| user has many bookings       | `Booking.user` (`@ManyToOne`, required) / `User.bookings`                                  |
| user has many refresh tokens | `RefreshToken.user` (`@ManyToOne`, required, `onDelete: 'CASCADE'`) / `User.refreshTokens` |

Required relations are marked `nullable: false`. The unique index on
(`showing_id`, `row`, `seat`) is declared on the `BookingSeat` class with
`@Index(..., { unique: true })`, and the check on the role with `@Check()` on
the `User` class.

### Booking in one transaction

`BookingsService.create()` opens a transaction with `DataSource.transaction()`,
inserts the booking with the id of the current user, then inserts all of its
seats. Whether a seat is free is decided by the unique index, not by a query in
the application, so two simultaneous requests cannot both get the same seat. If
the index rejects a seat, PostgreSQL reports the unique violation (`23505`),
TypeORM rolls the transaction back, and the service answers 409 with its own
message: neither the booking nor any of its seats stays in the database. Any
other database failure remains a server error.

Cancelling a booking deletes one row from `bookings`; its seats are removed by
the database through `ON DELETE CASCADE`.

### Where the checks live

- **Guards** check who is calling: a valid access token (`AccessTokenGuard`)
  and the role (`RolesGuard`). They run before the body is validated.
- **DTOs** (`class-validator`) check the shape of the input: required fields,
  types, ranges, date formats, email format, password length and the
  uniqueness of seats inside one request.
- **Services** check the rules that need the stored data: that a film and a
  hall exist, that a seat fits into the hall, that the password matches, and
  that a booking belongs to the user who cancels it.
- **The database** enforces what must hold even for simultaneous requests:
  unique emails, hall names and refresh token hashes, one booking per seat of
  a showing, the allowed roles, no deleted film or hall under an existing
  showing, and the single use of a refresh token.

`ValidationPipe` is registered globally with `whitelist: true`, so fields that
are not declared in a DTO never reach a service: that is how a `role` in the
registration body and a `userId` in the booking body are ignored.

## Rules worth knowing

- Prices are integers in the smallest currency unit: a ticket for 125.00 is
  stored as `12500`. The total price of a booking is the showing price
  multiplied by the number of seats.
- `startsAt` accepts any ISO 8601 date that is not in the past, is stored as
  `timestamptz` and is always returned in UTC.
- The `date` filter of `GET /showings` (`YYYY-MM-DD`) selects the showings that
  start on that day in UTC.
- Showings are ordered by start time, ascending or descending; showings that
  start at the same moment are ordered by `id`.
- A booking is all or nothing: if one of the requested seats is already taken,
  the answer is 409 and none of the seats is booked.
- The seats of a booking are returned ordered by row and seat.
- Numbers must fit a PostgreSQL `integer` and titles and names are limited to
  255 characters; larger values are answered with 400.
- `PATCH /films/:id` accepts any subset of fields, but `null` in a field is a
  wrong type (400): every column is NOT NULL.
- A change of role takes effect with the next access token; logging out
  revokes the refresh token, while the access token stays valid until it
  expires.

## Differences from homework 2

- Every route except reading the catalogue needs an access token; the
  management routes and the lists of all bookings need the role `admin`.
- `POST /showings/:id/bookings` books for the user of the token, and every
  booking response has a new field, `userId`.
- `DELETE /bookings/:id` lets a user cancel only own bookings (403 otherwise).
- New routes: `POST /auth/register`, `POST /auth/login`, `POST /auth/refresh`,
  `POST /auth/logout`, `GET /auth/me` and `GET /bookings/my`.
- The migration `AddUserIdToBookings` deletes the bookings that existed before
  it, as the task allows.
- The seed also creates the administrator, owner of the sample booking.
- The Compose project is `nestjs-hw-4` and publishes PostgreSQL on
  `127.0.0.1:55433` by default instead of port 5432.

## Tests and code quality

```bash
npm test            # unit tests, no database needed
npm run test:e2e    # end-to-end tests against PostgreSQL
npm run lint        # ESLint
npm run format      # Prettier
```

The e2e tests need the database container to be running and a `.env` file.
They do not touch the development data: they create their own database named
`<DB_NAME>_test` on the same server and rebuild its schema from the migrations
for every test file. They cover:

- every route and error case of homework 2, now called with an administrator
  and a user token, including `PATCH /films/:id` with `null` in every field;
- registration, login, refresh rotation, logout and `GET /auth/me`, with the
  bcrypt and SHA-256 hashes checked in the database, the same 401 for a wrong
  email and a wrong password, simultaneous refreshes of one token (exactly
  one wins), and expired, forged, tampered, unsigned and garbage access
  tokens, refresh tokens used as access tokens and the other way round;
- the access group of every route (401 without a token, 403 for a user on an
  admin route) and a Swagger document that agrees with it;
- the owner of a booking, `GET /bookings/my` and 403 for the booking of
  another user;
- the migrations (up, down one at a time, down to empty, up again) and the
  seed (idempotent, a working administrator).
