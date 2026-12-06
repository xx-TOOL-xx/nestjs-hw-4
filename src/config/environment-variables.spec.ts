import 'reflect-metadata';
import {
  DatabaseVariables,
  SeedVariables,
  validate,
  validateWith,
} from './environment-variables';

describe('environment validation', () => {
  const database: Record<string, string> = {
    DB_HOST: 'localhost',
    DB_PORT: '5432',
    DB_USER: 'cinema',
    DB_PASSWORD: 'cinema',
    DB_NAME: 'cinema',
  };
  const complete: Record<string, string> = {
    ...database,
    PORT: '4000',
    JWT_ACCESS_SECRET: 'a'.repeat(32),
    JWT_ACCESS_TTL_MINUTES: '15',
    REFRESH_TOKEN_TTL_DAYS: '7',
  };

  const without = (name: string): Record<string, string> =>
    Object.fromEntries(
      Object.entries(complete).filter(([key]) => key !== name),
    );

  it('accepts a complete configuration and converts numbers', () => {
    const config = validate(complete);

    expect(config.PORT).toBe(4000);
    expect(config.DB_PORT).toBe(5432);
    expect(config.DB_HOST).toBe('localhost');
    expect(config.JWT_ACCESS_TTL_MINUTES).toBe(15);
    expect(config.REFRESH_TOKEN_TTL_DAYS).toBe(7);
  });

  it('falls back to port 3000 when PORT is not set', () => {
    expect(validate(without('PORT')).PORT).toBe(3000);
  });

  it.each([
    'DB_HOST',
    'DB_PORT',
    'DB_USER',
    'DB_PASSWORD',
    'DB_NAME',
    'JWT_ACCESS_SECRET',
    'JWT_ACCESS_TTL_MINUTES',
    'REFRESH_TOKEN_TTL_DAYS',
  ])('refuses to start without %s', (name) => {
    expect(() => validate(without(name))).toThrow(name);
  });

  it('refuses a value that is empty or of a wrong type', () => {
    expect(() => validate({ ...complete, DB_HOST: '' })).toThrow('DB_HOST');
    expect(() => validate({ ...complete, DB_PORT: 'abc' })).toThrow('DB_PORT');
    expect(() => validate({ ...complete, PORT: '70000' })).toThrow('PORT');
  });

  it('refuses a secret that is too short to sign tokens safely', () => {
    expect(() =>
      validate({ ...complete, JWT_ACCESS_SECRET: 'a'.repeat(31) }),
    ).toThrow('JWT_ACCESS_SECRET');
  });

  it('keeps the access token in minutes and the refresh token in days', () => {
    for (const value of ['0', '61', '1.5', 'soon']) {
      expect(() =>
        validate({ ...complete, JWT_ACCESS_TTL_MINUTES: value }),
      ).toThrow('JWT_ACCESS_TTL_MINUTES');
    }
    for (const value of ['0', '91', '2.5', 'week']) {
      expect(() =>
        validate({ ...complete, REFRESH_TOKEN_TTL_DAYS: value }),
      ).toThrow('REFRESH_TOKEN_TTL_DAYS');
    }
    expect(validate({ ...complete, JWT_ACCESS_TTL_MINUTES: '60' })).toEqual(
      expect.objectContaining({ JWT_ACCESS_TTL_MINUTES: 60 }),
    );
  });

  it('does not leak the secret into the error message', () => {
    const secret = 'too-short-secret';
    let message = '';
    try {
      validate({ ...complete, JWT_ACCESS_SECRET: secret });
    } catch (error) {
      message = (error as Error).message;
    }

    expect(message).toContain('JWT_ACCESS_SECRET');
    expect(message).not.toContain(secret);
  });

  it('lets the migrations run with the database variables only', () => {
    expect(validateWith(DatabaseVariables, database).DB_PORT).toBe(5432);
  });

  it('requires a valid administrator for the seed script', () => {
    const seed = {
      ...database,
      ADMIN_EMAIL: 'admin@example.com',
      ADMIN_PASSWORD: 'admin-password',
    };

    expect(validateWith(SeedVariables, seed).ADMIN_EMAIL).toBe(
      'admin@example.com',
    );
    expect(() => validateWith(SeedVariables, database)).toThrow('ADMIN_EMAIL');
    expect(() =>
      validateWith(SeedVariables, { ...seed, ADMIN_EMAIL: 'admin' }),
    ).toThrow('ADMIN_EMAIL');
    expect(() =>
      validateWith(SeedVariables, { ...seed, ADMIN_PASSWORD: 'short' }),
    ).toThrow('ADMIN_PASSWORD');
  });
});
