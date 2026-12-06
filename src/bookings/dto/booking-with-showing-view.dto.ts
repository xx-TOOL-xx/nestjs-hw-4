import { ApiProperty } from '@nestjs/swagger';
import { ShowingView } from '../../showings/dto/showing-view.dto';
import { Booking } from '../entities/booking.entity';
import { BookingView } from './booking-view.dto';

/** A booking of `GET /bookings/my`, together with the showing it is for. */
export class BookingWithShowingView extends BookingView {
  @ApiProperty({ type: ShowingView, description: 'The booked showing' })
  showing: ShowingView;

  /** Expects the showing loaded together with its film and its hall. */
  static from(booking: Booking): BookingWithShowingView {
    return Object.assign(
      new BookingWithShowingView(),
      BookingView.fields(booking),
      { showing: ShowingView.from(booking.showing!) },
    );
  }
}
