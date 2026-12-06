import { applyDecorators } from '@nestjs/common';
import { ApiBearerAuth, ApiUnauthorizedResponse } from '@nestjs/swagger';
import { ErrorResponse } from '../../common/dto/error-response.dto';

/** Name of the security scheme registered in `app.setup.ts`. */
export const BEARER_SCHEME = 'bearer';

/**
 * Swagger only: marks a route that needs an access token, which shows the
 * lock icon, and documents its 401. Protection itself comes from the global
 * guard; the e2e tests check that the two agree for every route.
 */
export const ApiAccessToken = () =>
  applyDecorators(
    ApiBearerAuth(BEARER_SCHEME),
    ApiUnauthorizedResponse({
      type: ErrorResponse,
      description:
        'The access token is missing, malformed, expired or not signed by this service',
    }),
  );
