import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString } from 'class-validator';
import { Trim } from '../../common/trim.transform';

/**
 * Only the shape is checked here. Whether the email is registered and the
 * password is right is answered with one and the same 401.
 */
export class LoginDto {
  @ApiProperty({ example: 'viewer@example.com' })
  @Trim()
  @IsString()
  @IsNotEmpty()
  email: string;

  @ApiProperty({ example: 'correct-horse-battery' })
  @IsString()
  @IsNotEmpty()
  password: string;
}
