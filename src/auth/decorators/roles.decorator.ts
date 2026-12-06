import { applyDecorators, SetMetadata, UseGuards } from '@nestjs/common';
import { ApiForbiddenResponse } from '@nestjs/swagger';
import { ErrorResponse } from '../../common/dto/error-response.dto';
import { Role } from '../../users/role.enum';
import { RolesGuard } from '../guards/roles.guard';
import { ROLES_KEY } from '../metadata-keys';
import { ApiAccessToken } from './api-access-token.decorator';

/**
 * Restricts a route to the given roles: `@Roles(Role.Admin)`.
 *
 * `RolesGuard` runs after the global `AccessTokenGuard`, so the user is
 * already known: no token gives 401, a token with another role gives 403.
 */
export const Roles = (...roles: Role[]) =>
  applyDecorators(
    SetMetadata(ROLES_KEY, roles),
    UseGuards(RolesGuard),
    ApiAccessToken(),
    ApiForbiddenResponse({
      type: ErrorResponse,
      description: `Only for the ${roles.join(' or ')} role`,
    }),
  );
