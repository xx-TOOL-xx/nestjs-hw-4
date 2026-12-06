import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Showing } from '../../showings/entities/showing.entity';
import { User } from '../../users/entities/user.entity';
import { BookingSeat } from './booking-seat.entity';

/** The seats of a booking are rows of `booking_seats`, not a column here. */
@Entity('bookings')
export class Booking {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'showing_id', type: 'uuid' })
  showingId: string;

  /** The owner: the user of the access token that made the booking. */
  @Index('IDX_bookings_user_id')
  @Column({ name: 'user_id', type: 'uuid' })
  userId: string;

  /** Showing price multiplied by the number of seats, smallest currency unit. */
  @Column({ name: 'total_price', type: 'integer' })
  totalPrice: number;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  /** Required relation: a booking does not exist without its showing. */
  @ManyToOne(() => Showing, (showing) => showing.bookings, {
    nullable: false,
    onDelete: 'NO ACTION',
  })
  @JoinColumn({ name: 'showing_id' })
  showing?: Showing;

  /**
   * Required relation. A user with bookings cannot be deleted: a booking is
   * a record of a sale and does not disappear together with an account.
   */
  @ManyToOne(() => User, (user) => user.bookings, {
    nullable: false,
    onDelete: 'NO ACTION',
  })
  @JoinColumn({ name: 'user_id' })
  user?: User;

  /**
   * A booking has many seats. They are removed together with the booking by
   * the database: see `onDelete: 'CASCADE'` on `BookingSeat.booking`.
   */
  @OneToMany(() => BookingSeat, (seat) => seat.booking)
  seats?: BookingSeat[];
}
