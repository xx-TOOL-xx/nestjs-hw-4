import {
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import {
  DataSource,
  EntityManager,
  LessThanOrEqual,
  Repository,
} from 'typeorm';
import { EnvironmentVariables } from '../config/environment-variables';
import { User } from '../users/entities/user.entity';
import { UsersService } from '../users/users.service';
import { AccessTokenPayload, AuthUser } from './auth-user';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';
import { TokenPair } from './dto/token-pair.dto';
import { RefreshToken } from './entities/refresh-token.entity';
import { hashPassword, verifyPassword } from './password';
import { generateRefreshToken, hashRefreshToken } from './refresh-token';

const DAY_MS = 24 * 60 * 60 * 1000;

/** One message for an unknown email and a wrong password alike. */
export const INVALID_CREDENTIALS = 'Invalid email or password';

/** One message for a refresh token that is unknown, expired or used. */
export const INVALID_REFRESH_TOKEN =
  'The refresh token is invalid, expired or already used';

@Injectable()
export class AuthService {
  /** Compared against when the email is unknown; see `login()`. */
  private dummyHash?: Promise<string>;

  constructor(
    private readonly usersService: UsersService,
    private readonly jwtService: JwtService,
    private readonly config: ConfigService<EnvironmentVariables, true>,
    @InjectRepository(RefreshToken)
    private readonly refreshTokensRepository: Repository<RefreshToken>,
    @InjectDataSource()
    private readonly dataSource: DataSource,
  ) {}

  /** Stores only the bcrypt hash of the password; the role is always `user`. */
  async register(dto: RegisterDto): Promise<User> {
    const passwordHash = await hashPassword(dto.password);
    return this.usersService.create(dto.email, passwordHash);
  }

  /**
   * An unknown email and a wrong password give the same 401. A password is
   * checked against a dummy hash when the email is unknown, so the response
   * time does not tell whether an account exists either.
   */
  async login(dto: LoginDto): Promise<TokenPair> {
    const user = await this.usersService.findByEmail(dto.email);
    const matches = await verifyPassword(
      dto.password,
      user?.passwordHash ?? (await this.getDummyHash()),
    );
    if (user === null || !matches) {
      throw new UnauthorizedException(INVALID_CREDENTIALS);
    }
    return this.issueTokens(user, this.dataSource.manager);
  }

  /**
   * Rotation by atomic consumption: one `DELETE ... RETURNING` finds the
   * token and removes it. If two requests bring the same token, PostgreSQL
   * lets only one of them delete the row; the other gets no row back and
   * answers 401. An empty result covers every failure at once: the token is
   * unknown, expired or already used.
   *
   * The consumption and the new token are written in one transaction, so a
   * failure while issuing the new pair leaves the old token usable.
   */
  refresh(refreshToken: string): Promise<TokenPair> {
    return this.dataSource.transaction(async (manager) => {
      const result = await manager
        .createQueryBuilder()
        .delete()
        .from(RefreshToken)
        .where('token_hash = :tokenHash', {
          tokenHash: hashRefreshToken(refreshToken),
        })
        .andWhere('expires_at > :now', { now: new Date() })
        .returning(['userId'])
        .execute();

      // PostgreSQL returns the deleted rows, with the column names.
      const [consumed] = result.raw as { user_id: string }[];
      if (consumed === undefined) {
        throw new UnauthorizedException(INVALID_REFRESH_TOKEN);
      }

      // The role may have changed since the last login: read it again.
      const user = await manager.findOneBy(User, { id: consumed.user_id });
      if (user === null) {
        throw new UnauthorizedException(INVALID_REFRESH_TOKEN);
      }
      return this.issueTokens(user, manager);
    });
  }

  /**
   * Revokes one refresh token, and only one of the caller: the token must
   * belong to the user of the access token, otherwise nothing is deleted.
   */
  async logout(user: AuthUser, refreshToken: string): Promise<void> {
    const { affected } = await this.refreshTokensRepository.delete({
      tokenHash: hashRefreshToken(refreshToken),
      userId: user.id,
    });
    if (!affected) {
      throw new NotFoundException('Refresh token not found');
    }
  }

  async me(user: AuthUser): Promise<User> {
    const found = await this.usersService.findById(user.id);
    if (found === null) {
      throw new UnauthorizedException(
        'The user of this access token no longer exists',
      );
    }
    return found;
  }

  /**
   * The access token is a signed JWT with the user id and the role. The
   * refresh token is a random string; only its SHA-256 hash is stored.
   */
  private async issueTokens(
    user: User,
    manager: EntityManager,
  ): Promise<TokenPair> {
    const payload: AccessTokenPayload = { sub: user.id, role: user.role };
    const accessToken = await this.jwtService.signAsync(payload);

    const refreshToken = generateRefreshToken();
    const days = this.config.get('REFRESH_TOKEN_TTL_DAYS', { infer: true });
    const now = new Date();

    // Housekeeping: the expired tokens of this user can never be used again.
    await manager.delete(RefreshToken, {
      userId: user.id,
      expiresAt: LessThanOrEqual(now),
    });
    await manager.insert(RefreshToken, {
      userId: user.id,
      tokenHash: hashRefreshToken(refreshToken),
      expiresAt: new Date(now.getTime() + days * DAY_MS),
    });

    return Object.assign(new TokenPair(), { accessToken, refreshToken });
  }

  private getDummyHash(): Promise<string> {
    this.dummyHash ??= hashPassword(generateRefreshToken());
    return this.dummyHash;
  }
}
