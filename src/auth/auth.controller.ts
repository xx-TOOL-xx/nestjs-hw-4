import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { ErrorResponse } from '../common/dto/error-response.dto';
import { User } from '../users/entities/user.entity';
import type { AuthUser } from './auth-user';
import { AuthService } from './auth.service';
import { ApiAccessToken } from './decorators/api-access-token.decorator';
import { CurrentUser } from './decorators/current-user.decorator';
import { Public } from './decorators/public.decorator';
import { LoginDto } from './dto/login.dto';
import { RefreshTokenDto } from './dto/refresh-token.dto';
import { RegisterDto } from './dto/register.dto';
import { TokenPair } from './dto/token-pair.dto';

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Public()
  @Post('register')
  @ApiOperation({
    summary: 'Register a user',
    description:
      'The new user always gets the role user; a role in the body is ignored.',
  })
  @ApiCreatedResponse({
    type: User,
    description: 'The created user, without the password and its hash',
  })
  @ApiBadRequestResponse({
    type: ErrorResponse,
    description:
      'The email is malformed, or the password is shorter than 8 characters or longer than 72 bytes',
  })
  @ApiConflictResponse({
    type: ErrorResponse,
    description: 'A user with this email already exists',
  })
  register(@Body() dto: RegisterDto): Promise<User> {
    return this.authService.register(dto);
  }

  @Public()
  @Post('login')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Log in and get a pair of tokens' })
  @ApiOkResponse({ type: TokenPair })
  @ApiBadRequestResponse({
    type: ErrorResponse,
    description: 'The email or the password is missing or not a string',
  })
  @ApiUnauthorizedResponse({
    type: ErrorResponse,
    description:
      'Wrong email or wrong password; the message is the same and does not say which',
  })
  login(@Body() dto: LoginDto): Promise<TokenPair> {
    return this.authService.login(dto);
  }

  @Public()
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Exchange a refresh token for a new pair of tokens',
    description:
      'Needs no access token. The refresh token is consumed: after this call it is no longer valid.',
  })
  @ApiOkResponse({ type: TokenPair })
  @ApiBadRequestResponse({
    type: ErrorResponse,
    description: 'refreshToken is missing or not a string',
  })
  @ApiUnauthorizedResponse({
    type: ErrorResponse,
    description: 'The refresh token is unknown, expired or already used',
  })
  refresh(@Body() dto: RefreshTokenDto): Promise<TokenPair> {
    return this.authService.refresh(dto.refreshToken);
  }

  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiAccessToken()
  @ApiOperation({
    summary: 'Revoke a refresh token of the current user',
    description:
      'Signs one device out. The access token stays valid until it expires.',
  })
  @ApiNoContentResponse({ description: 'The refresh token is revoked' })
  @ApiBadRequestResponse({
    type: ErrorResponse,
    description: 'refreshToken is missing or not a string',
  })
  @ApiNotFoundResponse({
    type: ErrorResponse,
    description:
      'The refresh token does not exist or belongs to another user; nothing is revoked',
  })
  logout(
    @CurrentUser() user: AuthUser,
    @Body() dto: RefreshTokenDto,
  ): Promise<void> {
    return this.authService.logout(user, dto.refreshToken);
  }

  @Get('me')
  @ApiAccessToken()
  @ApiOperation({ summary: 'Get the current user' })
  @ApiOkResponse({ type: User })
  me(@CurrentUser() user: AuthUser): Promise<User> {
    return this.authService.me(user);
  }
}
