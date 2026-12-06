import { isUUID } from 'class-validator';
import { Request } from 'express';
import { Role } from '../users/role.enum';

/** The claims of an access token: who the user is and what they may do. */
export interface AccessTokenPayload {
  /** The user id, in the standard JWT "subject" claim. */
  sub: string;
  role: Role;
}

/** The user of the current request, put on it by `AccessTokenGuard`. */
export interface AuthUser {
  id: string;
  role: Role;
}

export type AuthenticatedRequest = Request & { user?: AuthUser };

const ROLES: readonly string[] = Object.values(Role);

/**
 * A valid signature proves the token was issued by this service; this check
 * also makes sure the claims have the shape the rest of the code relies on.
 */
export function isAccessTokenPayload(
  payload: unknown,
): payload is AccessTokenPayload {
  if (typeof payload !== 'object' || payload === null) {
    return false;
  }
  const { sub, role } = payload as Record<string, unknown>;
  return isUUID(sub) && typeof role === 'string' && ROLES.includes(role);
}
