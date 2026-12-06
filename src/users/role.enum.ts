/** The role decides which routes a user may call. */
export enum Role {
  /** Every registered visitor: books seats and cancels own bookings. */
  User = 'user',
  /** Manages films, halls and the schedule and sees every booking. */
  Admin = 'admin',
}
