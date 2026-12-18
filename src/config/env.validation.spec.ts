import 'reflect-metadata';
import { validateEnv } from './env.validation';

describe('validateEnv', () => {
  const validBase = {
    DATABASE_URL: 'postgresql://user:pass@localhost:5432/mosanada',
    JWT_SECRET: 'super-secret-jwt-key-1234',
  };

  it('applies default values for optional variables', () => {
    const result = validateEnv(validBase);

    expect(result.DATABASE_URL).toBe(validBase.DATABASE_URL);
    expect(result.JWT_SECRET).toBe(validBase.JWT_SECRET);
    expect(result.JWT_EXPIRES_IN).toBe('7d');
    expect(result.PORT).toBe(3000);
    expect(result.NODE_ENV).toBe('development');
    expect(result.THROTTLE_TTL_MS).toBe(60000);
    expect(result.THROTTLE_LIMIT).toBe(100);
  });

  it('throws when DATABASE_URL is missing', () => {
    expect(() =>
      validateEnv({
        JWT_SECRET: validBase.JWT_SECRET,
      }),
    ).toThrow(/DATABASE_URL/);
  });

  it('throws when JWT_SECRET is missing or shorter than 16 characters', () => {
    expect(() =>
      validateEnv({
        DATABASE_URL: validBase.DATABASE_URL,
      }),
    ).toThrow(/JWT_SECRET/);

    expect(() =>
      validateEnv({
        DATABASE_URL: validBase.DATABASE_URL,
        JWT_SECRET: 'too-short',
      }),
    ).toThrow(/JWT_SECRET/);
  });
});
