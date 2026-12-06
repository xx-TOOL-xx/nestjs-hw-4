import {
  Controller,
  ExecutionContext,
  Get,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { Role } from '../../users/role.enum';
import { AuthenticatedRequest } from '../auth-user';
import { Public } from '../decorators/public.decorator';
import { AccessTokenGuard } from './access-token.guard';

const SECRET = 'unit-test-secret-of-at-least-32-characters';
const USER_ID = '3fa85f64-5717-4562-b3fc-2c963f66afa6';

/** Its methods are only read for their metadata, never called. */
@Controller()
class SampleController {
  @Public()
  @Get('open')
  open() {}

  @Get('closed')
  closed() {}
}

describe('AccessTokenGuard', () => {
  const jwtService = new JwtService({
    secret: SECRET,
    signOptions: { algorithm: 'HS256', expiresIn: 60 },
    verifyOptions: { algorithms: ['HS256'] },
  });
  const guard = new AccessTokenGuard(new Reflector(), jwtService);

  const contextFor = (
    handler: keyof SampleController,
    authorization?: string,
  ): { context: ExecutionContext; request: AuthenticatedRequest } => {
    const request = {
      headers: authorization === undefined ? {} : { authorization },
    } as AuthenticatedRequest;
    const context = {
      // eslint-disable-next-line @typescript-eslint/unbound-method
      getHandler: () => SampleController.prototype[handler],
      getClass: () => SampleController,
      switchToHttp: () => ({ getRequest: () => request }),
    } as unknown as ExecutionContext;
    return { context, request };
  };

  const rejection = async (authorization?: string): Promise<string> => {
    const { context } = contextFor('closed', authorization);
    const failure = guard.canActivate(context);
    await expect(failure).rejects.toBeInstanceOf(UnauthorizedException);
    return failure.then(
      () => '',
      (error: Error) => error.message,
    );
  };

  it('lets a @Public() route through without looking for a token', async () => {
    const { context, request } = contextFor('open');

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(request.user).toBeUndefined();
  });

  it('puts the user of a valid token on the request', async () => {
    const token = await jwtService.signAsync({ sub: USER_ID, role: 'admin' });
    const { context, request } = contextFor('closed', `Bearer ${token}`);

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(request.user).toEqual({ id: USER_ID, role: Role.Admin });
  });

  it('accepts the scheme name in any case', async () => {
    const token = await jwtService.signAsync({ sub: USER_ID, role: 'user' });

    await expect(
      guard.canActivate(contextFor('closed', `bearer ${token}`).context),
    ).resolves.toBe(true);
  });

  it.each([
    ['no header', undefined],
    ['an empty header', ''],
    ['another scheme', 'Basic dXNlcjpwYXNzd29yZA=='],
    ['the scheme without a token', 'Bearer'],
    ['a token without the scheme', 'eyJhbGciOiJIUzI1NiJ9.e30.x'],
    ['two tokens', 'Bearer one two'],
  ])('answers 401 for %s', async (_case, authorization) => {
    expect(await rejection(authorization)).toMatch(/^Missing access token/);
  });

  it('answers 401 for a token that is not a JWT', async () => {
    expect(await rejection('Bearer garbage')).toBe('Invalid access token');
  });

  it('answers 401 for a token signed with another secret', async () => {
    const forged = await new JwtService({
      secret: 'another-secret-of-at-least-32-characters',
    }).signAsync({ sub: USER_ID, role: 'admin' });

    expect(await rejection(`Bearer ${forged}`)).toBe('Invalid access token');
  });

  it('answers 401 for an unsigned token', async () => {
    const encode = (part: object) =>
      Buffer.from(JSON.stringify(part)).toString('base64url');
    const unsigned = `${encode({ alg: 'none', typ: 'JWT' })}.${encode({ sub: USER_ID, role: 'admin' })}.`;

    expect(await rejection(`Bearer ${unsigned}`)).toBe('Invalid access token');
  });

  it('answers 401 and says so for an expired token', async () => {
    const expired = await jwtService.signAsync(
      { sub: USER_ID, role: 'user' },
      { expiresIn: -10 },
    );

    expect(await rejection(`Bearer ${expired}`)).toBe(
      'The access token has expired',
    );
  });

  it.each([
    ['no subject', { role: 'user' }],
    ['a subject that is not a UUID', { sub: 'admin', role: 'admin' }],
    ['no role', { sub: USER_ID }],
    ['an unknown role', { sub: USER_ID, role: 'root' }],
  ])('answers 401 for a signed token with %s', async (_case, payload) => {
    const token = await jwtService.signAsync(payload);

    expect(await rejection(`Bearer ${token}`)).toBe('Invalid access token');
  });
});
