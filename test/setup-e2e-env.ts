process.env.DATABASE_URL =
  process.env.DATABASE_URL ||
  'postgresql://test:test@localhost:5432/mosanada_test';
process.env.JWT_SECRET =
  process.env.JWT_SECRET || 'test-jwt-secret-at-least-16-chars';
process.env.NODE_ENV = process.env.NODE_ENV || 'test';
