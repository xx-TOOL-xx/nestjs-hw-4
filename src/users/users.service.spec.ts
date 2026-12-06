import { ConflictException } from '@nestjs/common';
import { instanceToPlain } from 'class-transformer';
import { QueryFailedError, Repository } from 'typeorm';
import { User } from './entities/user.entity';
import { Role } from './role.enum';
import { UsersService } from './users.service';

/** The error TypeORM throws when PostgreSQL rejects a query. */
const databaseError = (code: string): QueryFailedError =>
  new QueryFailedError(
    'query',
    [],
    Object.assign(new Error('raw database message'), { code }),
  );

describe('UsersService', () => {
  const repository = {
    create: jest.fn((data: Partial<User>) => Object.assign(new User(), data)),
    save: jest.fn((user: User) => Promise.resolve(user)),
    findOneBy: jest.fn(),
  };
  let service: UsersService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new UsersService(repository as unknown as Repository<User>);
  });

  it('creates a user with the role user and a normalized email', async () => {
    const user = await service.create('  Viewer@Example.COM ', 'hash');

    expect(user).toBeInstanceOf(User);
    expect(repository.create).toHaveBeenCalledWith({
      email: 'viewer@example.com',
      passwordHash: 'hash',
      role: Role.User,
    });
  });

  it('turns a unique violation on the email into 409 without database text', async () => {
    repository.save.mockRejectedValueOnce(databaseError('23505'));

    const failure = service.create('viewer@example.com', 'hash');

    await expect(failure).rejects.toBeInstanceOf(ConflictException);
    await expect(failure).rejects.toThrow(
      /^User with email viewer@example.com already exists$/,
    );
  });

  it('does not disguise other database failures', async () => {
    const outage = databaseError('08006');
    repository.save.mockRejectedValueOnce(outage);

    await expect(service.create('viewer@example.com', 'hash')).rejects.toBe(
      outage,
    );
  });

  it('looks a user up by the normalized email', async () => {
    repository.findOneBy.mockResolvedValue(null);

    await expect(service.findByEmail(' VIEWER@example.com')).resolves.toBe(
      null,
    );
    expect(repository.findOneBy).toHaveBeenCalledWith({
      email: 'viewer@example.com',
    });
  });

  it('never serializes the password hash', () => {
    const user = Object.assign(new User(), {
      id: 'user-id',
      email: 'viewer@example.com',
      passwordHash: '$2b$10$secret',
      role: Role.User,
      createdAt: new Date('2030-05-01T18:30:00.000Z'),
    });

    expect(instanceToPlain(user)).toEqual({
      id: 'user-id',
      email: 'viewer@example.com',
      role: 'user',
      createdAt: new Date('2030-05-01T18:30:00.000Z'),
    });
  });
});
