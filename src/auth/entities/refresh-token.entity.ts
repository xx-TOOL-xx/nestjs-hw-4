import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { User } from '../../users/entities/user.entity';
import { REFRESH_TOKEN_HASH_LENGTH } from '../refresh-token';

/**
 * One refresh token of one signed-in device. The row holds the SHA-256 hash
 * of the token, never the token itself, so a copy of the table gives no way
 * to sign in.
 */
@Entity('refresh_tokens')
export class RefreshToken {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index('IDX_refresh_tokens_user_id')
  @Column({ name: 'user_id', type: 'uuid' })
  userId: string;

  /** Hex SHA-256 of the token; unique, and what a refresh looks up. */
  @Column({
    name: 'token_hash',
    type: 'varchar',
    length: REFRESH_TOKEN_HASH_LENGTH,
    unique: true,
  })
  tokenHash: string;

  @Column({ name: 'expires_at', type: 'timestamptz' })
  expiresAt: Date;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  /** Required relation. Deleting a user deletes all of their tokens. */
  @ManyToOne(() => User, (user) => user.refreshTokens, {
    nullable: false,
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'user_id' })
  user?: User;
}
