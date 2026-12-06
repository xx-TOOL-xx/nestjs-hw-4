import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString } from 'class-validator';

/** The body of `POST /auth/refresh` and `POST /auth/logout`. */
export class RefreshTokenDto {
  @ApiProperty({
    example: 'kq2b6nV8Yx0y7Jf3m9rWl1sQe5tHc4uZ0pAoDiGjBvE',
    description: 'The refresh token of the last login or refresh',
  })
  @IsString()
  @IsNotEmpty()
  refreshToken: string;
}
