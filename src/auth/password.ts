import { applyDecorators } from '@nestjs/common';
import { compare, hash } from 'bcrypt';
import { IsByteLength, IsString, MinLength } from 'class-validator';

/** bcrypt cost factor: 2^10 rounds per hash. */
export const BCRYPT_ROUNDS = 10;

export const MIN_PASSWORD_LENGTH = 8;

/** bcrypt reads only the first 72 bytes of a password and ignores the rest. */
export const MAX_PASSWORD_BYTES = 72;

/**
 * The password rules of registration (and of the seeded administrator):
 * at least 8 characters, and no more than bcrypt can take into account.
 */
export const IsPassword = () =>
  applyDecorators(
    IsString(),
    MinLength(MIN_PASSWORD_LENGTH),
    IsByteLength(0, MAX_PASSWORD_BYTES, {
      message: `$property must not be longer than ${MAX_PASSWORD_BYTES} bytes`,
    }),
  );

export const hashPassword = (password: string): Promise<string> =>
  hash(password, BCRYPT_ROUNDS);

/**
 * A password longer than 72 bytes could not have been registered. bcrypt
 * would compare only its first 72 bytes, so it is refused here instead of
 * matching every string that shares that prefix.
 */
export async function verifyPassword(
  password: string,
  passwordHash: string,
): Promise<boolean> {
  const matches = await compare(password, passwordHash);
  return matches && Buffer.byteLength(password, 'utf8') <= MAX_PASSWORD_BYTES;
}
