import {
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import type { AuthUser } from '../auth/auth-user';
import { ApiAccessToken } from '../auth/decorators/api-access-token.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { ErrorResponse } from '../common/dto/error-response.dto';
import { Role } from '../users/role.enum';
import { BookingsService } from './bookings.service';
import { BookingView } from './dto/booking-view.dto';
import { BookingWithShowingView } from './dto/booking-with-showing-view.dto';

@ApiTags('bookings')
@Controller('bookings')
export class BookingsController {
  constructor(private readonly bookingsService: BookingsService) {}

  @Get()
  @Roles(Role.Admin)
  @ApiOperation({ summary: 'List all bookings of the service' })
  @ApiOkResponse({ type: [BookingView] })
  findAll(): Promise<BookingView[]> {
    return this.bookingsService.findAll();
  }

  @Get('my')
  @ApiAccessToken()
  @ApiOperation({
    summary: 'List the bookings of the current user with their showings',
  })
  @ApiOkResponse({ type: [BookingWithShowingView] })
  findMine(@CurrentUser() user: AuthUser): Promise<BookingWithShowingView[]> {
    return this.bookingsService.findByUser(user.id);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiAccessToken()
  @ApiOperation({
    summary: 'Cancel a booking and free its seats',
    description:
      'A user cancels only own bookings; an administrator cancels any.',
  })
  @ApiNoContentResponse({ description: 'Booking cancelled' })
  @ApiBadRequestResponse({
    type: ErrorResponse,
    description: 'The id is not a UUID',
  })
  @ApiForbiddenResponse({
    type: ErrorResponse,
    description: 'The booking belongs to another user',
  })
  @ApiNotFoundResponse({
    type: ErrorResponse,
    description: 'Booking not found',
  })
  remove(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ): Promise<void> {
    return this.bookingsService.remove(id, user);
  }
}
