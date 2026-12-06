import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { App } from 'supertest/types';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { setupApp } from '../src/app.setup';
import { migrateTestDatabase } from './test-database';

export type Http = ReturnType<typeof request>;

export const PASSWORD = 'correct-horse-battery';

/** A registered and logged-in user, with headers ready for supertest. */
export interface TestUser {
  id: string;
  email: string;
  accessToken: string;
  refreshToken: string;
  /** `{ Authorization: 'Bearer <accessToken>' }` for `.set()`. */
  auth: { Authorization: string };
}

export const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

/** The application on an empty test database built by the migrations. */
export async function startApp(): Promise<{
  app: INestApplication<App>;
  http: Http;
  dataSource: DataSource;
}> {
  await migrateTestDatabase();
  return createApp();
}

/** The application on the test database as it is. */
export async function createApp(): Promise<{
  app: INestApplication<App>;
  http: Http;
  dataSource: DataSource;
}> {
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();

  const app = moduleRef.createNestApplication<INestApplication<App>>();
  setupApp(app);
  await app.init();
  return {
    app,
    http: request(app.getHttpServer()),
    dataSource: app.get(DataSource),
  };
}

/** A unique email, so that tests never collide on the unique index. */
export const uniqueEmail = (name: string): string =>
  `${name}-${randomUUID()}@example.com`;

export async function logIn(
  http: Http,
  email: string,
  password = PASSWORD,
): Promise<{ accessToken: string; refreshToken: string }> {
  const { body } = await http
    .post('/auth/login')
    .send({ email, password })
    .expect(200);
  return body as { accessToken: string; refreshToken: string };
}

/** Registers a user with the role `user` and logs them in. */
export async function signUp(http: Http, name = 'viewer'): Promise<TestUser> {
  const email = uniqueEmail(name);
  const { body: user } = await http
    .post('/auth/register')
    .send({ email, password: PASSWORD })
    .expect(201);
  const tokens = await logIn(http, email);
  return { id: user.id, email, ...tokens, auth: bearer(tokens.accessToken) };
}

/**
 * The way README describes for an account that already exists: register
 * through the API, give it the role admin in the database, log in again so
 * that the new access token carries the new role.
 */
export async function signUpAdmin(
  http: Http,
  dataSource: DataSource,
): Promise<TestUser> {
  const user = await signUp(http, 'admin');
  await dataSource.query(`UPDATE users SET role = 'admin' WHERE id = $1`, [
    user.id,
  ]);
  const tokens = await logIn(http, user.email);
  return { ...user, ...tokens, auth: bearer(tokens.accessToken) };
}
