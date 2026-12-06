import { ClassConstructor, plainToInstance } from 'class-transformer';
import {
  IsEmail,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
  validateSync,
} from 'class-validator';
import { IsPassword } from '../auth/password';

/** Lower bound of the access token secret: 256 bits for HS256. */
export const MIN_SECRET_LENGTH = 32;

/**
 * The connection to PostgreSQL. This is all the TypeORM CLI (migrations) and
 * the e2e test helpers need, so they validate only these variables.
 */
export class DatabaseVariables {
  @IsString()
  @IsNotEmpty()
  DB_HOST: string;

  @IsInt()
  @Min(1)
  @Max(65535)
  DB_PORT: number;

  @IsString()
  @IsNotEmpty()
  DB_USER: string;

  @IsString()
  @IsNotEmpty()
  DB_PASSWORD: string;

  @IsString()
  @IsNotEmpty()
  DB_NAME: string;
}

/**
 * Every environment variable the application reads.
 * Described with the same class-validator decorators as the DTOs.
 */
export class EnvironmentVariables extends DatabaseVariables {
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(65535)
  PORT: number = 3000;

  /** Signs and verifies the access tokens (HS256). */
  @IsString()
  @MinLength(MIN_SECRET_LENGTH)
  JWT_ACCESS_SECRET: string;

  /** An access token lives minutes. */
  @IsInt()
  @Min(1)
  @Max(60)
  JWT_ACCESS_TTL_MINUTES: number;

  /** A refresh token lives days. */
  @IsInt()
  @Min(1)
  @Max(90)
  REFRESH_TOKEN_TTL_DAYS: number;
}

/**
 * The seed script needs the database and the administrator it creates.
 * The application itself never reads the administrator's credentials.
 */
export class SeedVariables extends DatabaseVariables {
  @IsEmail()
  @MaxLength(255)
  ADMIN_EMAIL: string;

  @IsPassword()
  ADMIN_PASSWORD: string;
}

/**
 * Checks `config` against one of the classes above. Throwing here stops the
 * process before it does anything, so a missing or malformed variable is
 * reported at once.
 */
export function validateWith<T extends object>(
  variables: ClassConstructor<T>,
  config: Record<string, unknown>,
): T {
  const validatedConfig = plainToInstance(variables, config, {
    // Environment values are strings; this turns "5432" into 5432.
    enableImplicitConversion: true,
  });

  const errors = validateSync(validatedConfig);

  if (errors.length > 0) {
    throw new Error(errors.toString());
  }

  return validatedConfig;
}

/** Called by `ConfigModule` on startup: the application's own variables. */
export function validate(
  config: Record<string, unknown>,
): EnvironmentVariables {
  return validateWith(EnvironmentVariables, config);
}
