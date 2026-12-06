import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { hashPassword, IsPassword, verifyPassword } from './password';

class Form {
  @IsPassword()
  password: unknown;
}

const problems = (password: unknown): string[] =>
  validateSync(plainToInstance(Form, { password })).flatMap((error) =>
    Object.values(error.constraints ?? {}),
  );

describe('passwords', () => {
  it('are stored as bcrypt hashes that verify the original only', async () => {
    const passwordHash = await hashPassword('correct-horse');

    expect(passwordHash).toMatch(/^\$2b\$10\$[./A-Za-z0-9]{53}$/);
    expect(passwordHash).not.toContain('correct-horse');
    await expect(verifyPassword('correct-horse', passwordHash)).resolves.toBe(
      true,
    );
    await expect(verifyPassword('correct-horsf', passwordHash)).resolves.toBe(
      false,
    );
  });

  it('get a new salt every time', async () => {
    expect(await hashPassword('correct-horse')).not.toBe(
      await hashPassword('correct-horse'),
    );
  });

  it('never match a longer string that bcrypt would cut to 72 bytes', async () => {
    const registered = 'x'.repeat(72);
    const passwordHash = await hashPassword(registered);

    await expect(verifyPassword(registered, passwordHash)).resolves.toBe(true);
    await expect(
      verifyPassword(`${registered}-anything`, passwordHash),
    ).resolves.toBe(false);
  });

  it('need at least 8 characters and at most 72 bytes', () => {
    expect(problems('12345678')).toEqual([]);
    expect(problems('x'.repeat(72))).toEqual([]);
    expect(problems('1234567')).toEqual([
      'password must be longer than or equal to 8 characters',
    ]);
    expect(problems('x'.repeat(73))).toEqual([
      'password must not be longer than 72 bytes',
    ]);
    // 40 two-byte letters: 40 characters, but 80 bytes in UTF-8.
    expect(problems('é'.repeat(40))).toEqual([
      'password must not be longer than 72 bytes',
    ]);
    expect(problems(12345678)).toContain('password must be a string');
  });
});
