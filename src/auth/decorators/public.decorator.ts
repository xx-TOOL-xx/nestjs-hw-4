import { SetMetadata } from '@nestjs/common';
import { IS_PUBLIC_KEY } from '../metadata-keys';

/**
 * Every route needs an access token unless it is marked with `@Public()`:
 * `AccessTokenGuard` is global, so a new route is protected by default.
 */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);
