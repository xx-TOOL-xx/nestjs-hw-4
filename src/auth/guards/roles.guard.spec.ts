import {
  Controller,
  ExecutionContext,
  ForbiddenException,
  Get,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Role } from '../../users/role.enum';
import { AuthUser } from '../auth-user';
import { Roles } from '../decorators/roles.decorator';
import { RolesGuard } from './roles.guard';

/** Its methods are only read for their metadata, never called. */
@Controller()
class SampleController {
  @Roles(Role.Admin)
  @Get('admin')
  admin() {}

  @Get('anyone')
  anyone() {}
}

describe('RolesGuard', () => {
  const guard = new RolesGuard(new Reflector());

  const contextFor = (
    handler: keyof SampleController,
    user?: AuthUser,
  ): ExecutionContext =>
    ({
      // eslint-disable-next-line @typescript-eslint/unbound-method
      getHandler: () => SampleController.prototype[handler],
      getClass: () => SampleController,
      switchToHttp: () => ({ getRequest: () => ({ user }) }),
    }) as unknown as ExecutionContext;

  const admin: AuthUser = { id: 'admin-id', role: Role.Admin };
  const user: AuthUser = { id: 'user-id', role: Role.User };

  it('lets the required role through', () => {
    expect(guard.canActivate(contextFor('admin', admin))).toBe(true);
  });

  it('answers 403 for another role', () => {
    expect(() => guard.canActivate(contextFor('admin', user))).toThrow(
      ForbiddenException,
    );
    expect(() => guard.canActivate(contextFor('admin', user))).toThrow(
      'Only the admin role may do this',
    );
  });

  it('answers 401 when there is no user at all', () => {
    expect(() => guard.canActivate(contextFor('admin'))).toThrow(
      UnauthorizedException,
    );
  });

  it('does not restrict a route without @Roles()', () => {
    expect(guard.canActivate(contextFor('anyone', user))).toBe(true);
  });
});
