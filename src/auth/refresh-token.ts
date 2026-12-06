import { createHash, randomBytes } from 'node:crypto';

/** 256 random bits: far beyond guessing, so a fast hash is enough. */
const REFRESH_TOKEN_BYTES = 32;

/** Length of a hex SHA-256 digest. */
export const REFRESH_TOKEN_HASH_LENGTH = 64;

/** A refresh token is an opaque random string, not a JWT. */
export const generateRefreshToken = (): string =>
  randomBytes(REFRESH_TOKEN_BYTES).toString('base64url');

/**
 * Deterministic, unlike bcrypt: the same token always gives the same hash, so
 * the database can find and delete the row by the hash in one query.
 */
export const hashRefreshToken = (token: string): string =>
  createHash('sha256').update(token, 'utf8').digest('hex');
