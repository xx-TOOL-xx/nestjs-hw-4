import { NotFoundException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { DataSource, Repository } from 'typeorm';
import { EnvironmentVariables } from '../config/environment-variables';
import { User } from '../users/entities/user.entity';
import { Role } from '../users/role.enum';
import { UsersService } from '../users/users.service';
import {
  AuthService,
  INVALID_CREDENTIALS,
  INVALID_REFRESH_TOKEN,
} from './auth.service';
import { RefreshToken } from './entities/refresh-token.entity';
import * as password from './password';
import { hashRefreshToken } from './refresh-token';

const USER_ID = '3fa85f64-5717-4562-b3fc-2c963f66afa6';

describe('AuthService', () => {
  const jwtService = new JwtService({
    secret: 'unit-test-secret-of-at-least-32-characters',
    signOptions: { expiresIn: 900 },
  });
  const config = {
    get: jest.fn(() => 7),
  } as unknown as ConfigService<EnvironmentVariables, true>;
  const usersService = {
    create: jest.fn(),
    findByEmail: jest.fn(),
    findById: jest.fn(),
  };
  const refreshTokensRepository = { delete: jest.fn() };
  /** The fluent DELETE ... RETURNING of `refresh()`. */
  const deleteQuery = {
    delete: jest.fn(),
    from: jest.fn(),
    where: jest.fn(),
    andWhere: jest.fn(),
    returning: jest.fn(),
    execute: jest.fn(),
  };
  const manager = {
    createQueryBuilder: jest.fn(() => deleteQuery),
    findOneBy: jest.fn(),
    delete: jest.fn(),
    insert: jest.fn(),
  };
  const dataSource = {
    manager,
    transaction: jest.fn((work: (m: typeof manager) => unknown) =>
      work(manager),
    ),
  };
  let service: AuthService;
  let user: User;

  beforeAll(async () => {
    user = Object.assign(new User(), {
      id: USER_ID,
      email: 'viewer@example.com',
      passwordHash: await password.hashPassword('correct-horse'),
      role: Role.User,
    });
  });

  beforeEach(() => {
    jest.clearAllMocks();
    for (const step of ['delete', 'from', 'where', 'andWhere', 'returning']) {
      deleteQuery[step as keyof typeof deleteQuery].mockReturnValue(
        deleteQuery,
      );
    }
    service = new AuthService(
      usersService as unknown as UsersService,
      jwtService,
      config,
      refreshTokensRepository as unknown as Repository<RefreshToken>,
      dataSource as unknown as DataSource,
    );
  });

  /** The refresh token row written by the last `issueTokens()`. */
  const insertedToken = (): Partial<RefreshToken> =>
    manager.insert.mock.lastCall![1] as Partial<RefreshToken>;

  describe('register', () => {
    it('passes a bcrypt hash, never the password, to the users service', async () => {
      usersService.create.mockResolvedValue(user);

      await service.register({
        email: 'viewer@example.com',
        password: 'correct-horse',
      });

      const [email, passwordHash] = usersService.create.mock.lastCall as [
        string,
        string,
      ];
      expect(email).toBe('viewer@example.com');
      expect(passwordHash).not.toBe('correct-horse');
      await expect(
        password.verifyPassword('correct-horse', passwordHash),
      ).resolves.toBe(true);
    });
  });

  describe('login', () => {
    it('issues an access token with the id and the role and stores a hashed refresh token', async () => {
      usersService.findByEmail.mockResolvedValue(user);

      const pair = await service.login({
        email: 'viewer@example.com',
        password: 'correct-horse',
      });

      const payload = await jwtService.verifyAsync<Record<string, unknown>>(
        pair.accessToken,
      );
      expect(payload).toMatchObject({ sub: USER_ID, role: 'user' });
      expect(payload.exp).toBe((payload.iat as number) + 900);

      const stored = insertedToken();
      expect(stored.userId).toBe(USER_ID);
      expect(stored.tokenHash).toBe(hashRefreshToken(pair.refreshToken));
      expect(JSON.stringify(stored)).not.toContain(pair.refreshToken);
      // REFRESH_TOKEN_TTL_DAYS is 7 in this test.
      const days =
        (stored.expiresAt!.getTime() - Date.now()) / (24 * 60 * 60 * 1000);
      expect(days).toBeGreaterThan(6.99);
      expect(days).toBeLessThanOrEqual(7);
    });

    it('gives the same 401 for an unknown email and a wrong password', async () => {
      const verify = jest.spyOn(password, 'verifyPassword');

      usersService.findByEmail.mockResolvedValue(null);
      const unknown = service.login({
        email: 'nobody@example.com',
        password: 'correct-horse',
      });
      await expect(unknown).rejects.toThrow(
        new UnauthorizedException(INVALID_CREDENTIALS),
      );

      usersService.findByEmail.mockResolvedValue(user);
      const wrong = service.login({
        email: 'viewer@example.com',
        password: 'wrong-horse',
      });
      await expect(wrong).rejects.toThrow(
        new UnauthorizedException(INVALID_CREDENTIALS),
      );

      // A password was checked in both cases, so the timing is alike too.
      expect(verify).toHaveBeenCalledTimes(2);
      expect(manager.insert).not.toHaveBeenCalled();
      verify.mockRestore();
    });
  });

  describe('refresh', () => {
    it('consumes the token with one DELETE ... RETURNING and issues a new pair', async () => {
      deleteQuery.execute.mockResolvedValue({ raw: [{ user_id: USER_ID }] });
      manager.findOneBy.mockResolvedValue(user);

      const pair = await service.refresh('old-token');

      expect(dataSource.transaction).toHaveBeenCalledTimes(1);
      expect(deleteQuery.from).toHaveBeenCalledWith(RefreshToken);
      expect(deleteQuery.where).toHaveBeenCalledWith(
        'token_hash = :tokenHash',
        { tokenHash: hashRefreshToken('old-token') },
      );
      expect(deleteQuery.andWhere).toHaveBeenCalledWith(
        'expires_at > :now',
        expect.objectContaining({ now: expect.any(Date) }),
      );
      expect(deleteQuery.returning).toHaveBeenCalledWith(['userId']);
      expect(pair.refreshToken).not.toBe('old-token');
      expect(insertedToken().tokenHash).toBe(
        hashRefreshToken(pair.refreshToken),
      );
    });

    it('answers 401 when nothing was deleted: unknown, expired or used', async () => {
      deleteQuery.execute.mockResolvedValue({ raw: [] });

      await expect(service.refresh('used-token')).rejects.toThrow(
        new UnauthorizedException(INVALID_REFRESH_TOKEN),
      );
      expect(manager.findOneBy).not.toHaveBeenCalled();
      expect(manager.insert).not.toHaveBeenCalled();
    });

    it('signs the new access token with the current role', async () => {
      deleteQuery.execute.mockResolvedValue({ raw: [{ user_id: USER_ID }] });
      manager.findOneBy.mockResolvedValue(
        Object.assign(new User(), { ...user, role: Role.Admin }),
      );

      const pair = await service.refresh('old-token');

      await expect(
        jwtService.verifyAsync(pair.accessToken),
      ).resolves.toMatchObject({ role: 'admin' });
    });
  });

  describe('logout', () => {
    it('deletes the token only together with the id of the caller', async () => {
      refreshTokensRepository.delete.mockResolvedValue({ affected: 1 });

      await service.logout({ id: USER_ID, role: Role.User }, 'some-token');

      expect(refreshTokensRepository.delete).toHaveBeenCalledWith({
        tokenHash: hashRefreshToken('some-token'),
        userId: USER_ID,
      });
    });

    it('answers 404 when the caller has no such token', async () => {
      refreshTokensRepository.delete.mockResolvedValue({ affected: 0 });

      await expect(
        service.logout({ id: USER_ID, role: Role.User }, 'foreign-token'),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('me', () => {
    it('answers 401 when the user of the token no longer exists', async () => {
      usersService.findById.mockResolvedValue(null);

      await expect(
        service.me({ id: USER_ID, role: Role.User }),
      ).rejects.toBeInstanceOf(UnauthorizedException);
    });
  });
});
