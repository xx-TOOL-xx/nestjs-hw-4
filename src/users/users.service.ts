import { ConflictException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { isPostgresError, PostgresErrorCode } from '../common/postgres-error';
import { User } from './entities/user.entity';
import { Role } from './role.enum';

/**
 * Emails are compared without regard to case and surrounding spaces, so they
 * are stored in one form: `Viewer@Example.com` and `viewer@example.com` are
 * the same account.
 */
export const normalizeEmail = (email: string): string =>
  email.trim().toLowerCase();

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(User)
    private readonly usersRepository: Repository<User>,
  ) {}

  /**
   * Creates a user with the role `user`; nothing a client sends can change
   * that. The unique constraint on `users.email` decides whether the email
   * is free, so two simultaneous registrations cannot both get it.
   */
  async create(email: string, passwordHash: string): Promise<User> {
    const normalized = normalizeEmail(email);
    try {
      return await this.usersRepository.save(
        this.usersRepository.create({
          email: normalized,
          passwordHash,
          role: Role.User,
        }),
      );
    } catch (error) {
      if (isPostgresError(error, PostgresErrorCode.UniqueViolation)) {
        throw new ConflictException(
          `User with email ${normalized} already exists`,
        );
      }
      throw error;
    }
  }

  /** The entity includes the password hash: for checking a password only. */
  findByEmail(email: string): Promise<User | null> {
    return this.usersRepository.findOneBy({ email: normalizeEmail(email) });
  }

  findById(id: string): Promise<User | null> {
    return this.usersRepository.findOneBy({ id });
  }
}
