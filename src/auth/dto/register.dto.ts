import { ApiProperty } from '@nestjs/swagger';
import { IsEmail, MaxLength } from 'class-validator';
import { MAX_NAME_LENGTH } from '../../common/column-limits';
import { Trim } from '../../common/trim.transform';
import {
  IsPassword,
  MAX_PASSWORD_BYTES,
  MIN_PASSWORD_LENGTH,
} from '../password';

/**
 * There is no `role` field: whatever role a client sends is dropped by the
 * global ValidationPipe (`whitelist: true`), and a new user is always `user`.
 */
export class RegisterDto {
  @ApiProperty({
    example: 'viewer@example.com',
    maxLength: MAX_NAME_LENGTH,
    description: 'Unique; compared and stored in lower case',
  })
  @Trim()
  @IsEmail()
  @MaxLength(MAX_NAME_LENGTH)
  email: string;

  @ApiProperty({
    example: 'correct-horse-battery',
    minLength: MIN_PASSWORD_LENGTH,
    description: `At least ${MIN_PASSWORD_LENGTH} characters and at most ${MAX_PASSWORD_BYTES} bytes, the length bcrypt can hash`,
  })
  @IsPassword()
  password: string;
}
