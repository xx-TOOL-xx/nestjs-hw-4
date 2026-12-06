import {
  ClassSerializerInterceptor,
  INestApplication,
  ValidationPipe,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { BEARER_SCHEME } from './auth/decorators/api-access-token.decorator';
import { GlobalExceptionFilter } from './common/filters/global-exception.filter';

/** Shared by `main.ts` and the e2e tests so both run the same pipeline. */
export function setupApp(app: INestApplication): void {
  app.useGlobalPipes(
    new ValidationPipe({
      // Fields that are not declared in a DTO never reach a service.
      whitelist: true,
      // Turns plain bodies and query strings into DTO instances.
      transform: true,
    }),
  );
  // Applies the class-transformer decorators of the returned instances:
  // `@Exclude()` keeps `User.passwordHash` out of every response.
  app.useGlobalInterceptors(new ClassSerializerInterceptor(app.get(Reflector)));
  // One error structure for the whole API.
  app.useGlobalFilters(new GlobalExceptionFilter());

  const config = new DocumentBuilder()
    .setTitle('Cinema Booking API')
    .setDescription(
      'Films, halls, showings and seat bookings of a cinema. Routes with a lock need an access token: log in, then press "Authorize" and paste the accessToken.',
    )
    .setVersion('1.0')
    .addBearerAuth(
      {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
        description: 'The accessToken of POST /auth/login or /auth/refresh',
      },
      BEARER_SCHEME,
    )
    .build();
  const documentFactory = () => SwaggerModule.createDocument(app, config);
  SwaggerModule.setup('docs', app, documentFactory, {
    // Keeps the token in the UI after a page reload.
    swaggerOptions: { persistAuthorization: true },
  });
}
