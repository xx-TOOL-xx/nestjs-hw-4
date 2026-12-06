import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import { AuthenticatedRequest, AuthUser } from '../auth-user';

/**
 * The user of the access token: `@CurrentUser() user: AuthUser`.
 * `AccessTokenGuard` puts it on the request before the handler runs.
 */
export const CurrentUser = createParamDecorator(
  (_data: unknown, context: ExecutionContext): AuthUser => {
    const { user } = context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (user === undefined) {
      // A programming error, not a client error: the route is @Public().
      throw new Error('@CurrentUser() is used on a route without a token');
    }
    return user;
  },
);
