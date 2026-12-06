import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Every booking gets an owner. The column is NOT NULL and the bookings made
 * before this migration have no owner to put there, so they are deleted
 * first; their seats go with them through ON DELETE CASCADE. The database
 * before homework 4 is a development database, so nothing of value is lost.
 *
 * `down` drops the column again. It cannot bring the deleted bookings back,
 * but it returns the schema to exactly what it was.
 */
export class AddUserIdToBookings1796561441153 implements MigrationInterface {
  name = 'AddUserIdToBookings1796561441153';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DELETE FROM "bookings"`);
    await queryRunner.query(
      `ALTER TABLE "bookings" ADD "user_id" uuid NOT NULL`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_bookings_user_id" ON "bookings"  ("user_id") `,
    );
    await queryRunner.query(
      `ALTER TABLE "bookings" ADD CONSTRAINT "FK_64cd97487c5c42806458ab5520c" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "bookings" DROP CONSTRAINT "FK_64cd97487c5c42806458ab5520c"`,
    );
    await queryRunner.query(`DROP INDEX "public"."IDX_bookings_user_id"`);
    await queryRunner.query(`ALTER TABLE "bookings" DROP COLUMN "user_id"`);
  }
}
