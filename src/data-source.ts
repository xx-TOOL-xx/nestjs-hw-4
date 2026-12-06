import 'dotenv/config';
import { extname } from 'node:path';
import { DataSource } from 'typeorm';
import { RefreshToken } from './auth/entities/refresh-token.entity';
import { BookingSeat } from './bookings/entities/booking-seat.entity';
import { Booking } from './bookings/entities/booking.entity';
import {
  DatabaseVariables,
  validateWith,
} from './config/environment-variables';
import { Film } from './films/entities/film.entity';
import { Hall } from './halls/entities/hall.entity';
import { Showing } from './showings/entities/showing.entity';
import { User } from './users/entities/user.entity';

/**
 * Connection for the TypeORM CLI (migrations) and for the seed script.
 *
 * These run outside NestJS, so there is no `ConfigService` here: the
 * variables are read from `.env` by dotenv and checked by the same classes
 * the application uses. Only the connection is needed, so the token settings
 * are not required here. The application itself never imports this file.
 */
const env = validateWith(DatabaseVariables, process.env);

export default new DataSource({
  type: 'postgres',
  uuidExtension: 'pgcrypto',
  host: env.DB_HOST,
  port: env.DB_PORT,
  username: env.DB_USER,
  password: env.DB_PASSWORD,
  database: env.DB_NAME,
  // The CLI has no autoLoadEntities, so the entities are listed by hand.
  entities: [Film, Hall, Showing, Booking, BookingSeat, User, RefreshToken],
  // .ts files when run through ts-node, .js files when run from dist.
  migrations: [`${__dirname}/migrations/*${extname(__filename)}`],
});
