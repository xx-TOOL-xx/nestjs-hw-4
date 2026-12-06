import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService, TokenExpiredError } from '@nestjs/jwt';
import { AuthenticatedRequest, isAccessTokenPayload } from '../auth-user';
import { IS_PUBLIC_KEY } from '../metadata-keys';

/** `Bearer <token>`; the scheme name is case-insensitive (RFC 7235). */
const BEARER_HEADER = /^Bearer +(\S+)$/i;

/**
 * Registered globally, so it guards every route that is not `@Public()`.
 *
 * The access token is checked by its signature and expiry only: it is not
 * stored anywhere, and no database query is made. The user of a valid token
 * is put on the request for `@CurrentUser()` and `RolesGuard`.
 */
@Injectable()
export class AccessTokenGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwtService: JwtService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean | undefined>(
      IS_PUBLIC_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (isPublic) {
      return true;
    }

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const match = BEARER_HEADER.exec(request.headers.authorization ?? '');
    if (match === null) {
      throw new UnauthorizedException(
        'Missing access token: send the header "Authorization: Bearer <token>"',
      );
    }

    let payload: unknown;
    try {
      // The algorithm is pinned in JwtModule: HS256 only, never "none".
      payload = await this.jwtService.verifyAsync(match[1]);
    } catch (error) {
      throw new UnauthorizedException(
        error instanceof TokenExpiredError
          ? 'The access token has expired'
          : 'Invalid access token',
      );
    }
    if (!isAccessTokenPayload(payload)) {
      throw new UnauthorizedException('Invalid access token');
    }

    request.user = { id: payload.sub, role: payload.role };
    return true;
  }
}
