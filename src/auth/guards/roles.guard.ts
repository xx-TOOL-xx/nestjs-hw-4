import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Role } from '../../users/role.enum';
import { AuthenticatedRequest } from '../auth-user';
import { ROLES_KEY } from '../metadata-keys';

/**
 * Checks the role of the user that `AccessTokenGuard` has put on the
 * request. The role comes from the token, so no database query is needed.
 */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const roles = this.reflector.getAllAndOverride<Role[] | undefined>(
      ROLES_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (roles === undefined || roles.length === 0) {
      return true;
    }

    const { user } = context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (user === undefined) {
      throw new UnauthorizedException('Missing access token');
    }
    if (!roles.includes(user.role)) {
      throw new ForbiddenException(
        `Only the ${roles.join(' or ')} role may do this`,
      );
    }
    return true;
  }
}
