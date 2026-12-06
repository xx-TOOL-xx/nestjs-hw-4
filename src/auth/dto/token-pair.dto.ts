import { ApiProperty } from '@nestjs/swagger';

/** The answer of a login and of a refresh. */
export class TokenPair {
  @ApiProperty({
    example: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...',
    description:
      'JWT for the header "Authorization: Bearer <token>"; lives JWT_ACCESS_TTL_MINUTES minutes',
  })
  accessToken: string;

  @ApiProperty({
    example: 'kq2b6nV8Yx0y7Jf3m9rWl1sQe5tHc4uZ0pAoDiGjBvE',
    description:
      'Opaque random string for POST /auth/refresh and POST /auth/logout; single use, lives REFRESH_TOKEN_TTL_DAYS days',
  })
  refreshToken: string;
}
