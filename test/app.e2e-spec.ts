import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test, TestingModule } from '@nestjs/testing';
import { Role } from '@prisma/client';
import request from 'supertest';
import { App } from 'supertest/types';
import { configureApp } from '../src/app.factory';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';

describe('Application HTTP Pipeline (e2e)', () => {
  let app: INestApplication<App>;
  let jwtService: JwtService;
  const queryRawMock = jest.fn();

  beforeAll(async () => {
    const prismaMock = {
      $connect: jest.fn().mockResolvedValue(undefined),
      $disconnect: jest.fn().mockResolvedValue(undefined),
      $queryRaw: queryRawMock,
    };

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue(prismaMock)
      .compile();

    app = moduleFixture.createNestApplication();
    configureApp(app);
    await app.init();

    jwtService = moduleFixture.get(JwtService);
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
  });

  beforeEach(() => {
    queryRawMock.mockReset();
    queryRawMock.mockResolvedValue([{ '?column?': 1 }]);
  });

  it('redirects GET / to /api/docs', async () => {
    const res = await request(app.getHttpServer()).get('/').expect(302);
    expect(res.headers.location).toBe('/api/docs');
  });

  it('serves upgraded OpenAPI 3.0 JSON at GET /api/docs-json', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/docs-json')
      .expect(200);

    const spec = res.body as {
      info: { title: string; version: string };
      paths: Record<string, unknown>;
      components: { schemas: Record<string, unknown> };
    };

    expect(spec.info.title).toBe('Mosanada SaaS API');
    expect(spec.info.version).toBe('2.0.0');
    expect(spec.paths['/api/health']).toBeDefined();
    expect(spec.paths['/api/reports/trial-balance']).toBeDefined();
    expect(spec.paths['/api/reports/saas-metrics']).toBeDefined();
    expect(spec.components.schemas.ErrorResponseDto).toBeDefined();
    expect(spec.components.schemas.PaginationMetaDto).toBeDefined();
  });

  it('serves Scalar Interactive API Reference at GET /api/reference', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/reference')
      .expect(200);

    expect(res.text).toContain('@scalar/api-reference');
    expect(res.text).toContain('/api/docs-json');
  });

  it('reports 200 ok on GET /api/health and 503 when DB check fails', async () => {
    const okRes = await request(app.getHttpServer())
      .get('/api/health')
      .expect(200);
    const okBody = okRes.body as { status: string; database: string };
    expect(okBody.status).toBe('ok');
    expect(okBody.database).toBe('up');

    queryRawMock.mockRejectedValueOnce(new Error('DB connection lost'));
    const failRes = await request(app.getHttpServer())
      .get('/api/health')
      .expect(503);
    const failBody = failRes.body as { statusCode: number; path: string };
    expect(failBody.statusCode).toBe(503);
    expect(failBody.path).toBe('/api/health');
  });

  it('returns 401 with ErrorResponseDto shape on unauthenticated protected routes', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/plans')
      .expect(401);
    const body = res.body as {
      statusCode: number;
      error: string;
      message: string;
      timestamp: string;
      path: string;
    };

    expect(body.statusCode).toBe(401);
    expect(body.path).toBe('/api/plans');
    expect(typeof body.timestamp).toBe('string');
  });

  it('enforces ParseUUIDPipe on :id params', async () => {
    const adminToken = jwtService.sign({
      userId: 'user-1',
      tenantId: 'tenant-1',
      role: Role.ADMIN,
    });

    await request(app.getHttpServer())
      .get('/api/plans/not-a-valid-uuid')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(400);
  });

  it('rejects non-whitelisted properties via global ValidationPipe', async () => {
    await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({
        companyName: 'Acme Corp',
        email: 'admin@acme.com',
        password: 'StrongPassword123!',
        extraField: 'should-be-rejected',
      })
      .expect(400);
  });

  it('enforces RolesGuard (403 Forbidden for MEMBER on ADMIN-only routes)', async () => {
    const memberToken = jwtService.sign({
      userId: 'user-2',
      tenantId: 'tenant-1',
      role: Role.MEMBER,
    });

    await request(app.getHttpServer())
      .post('/api/users')
      .set('Authorization', `Bearer ${memberToken}`)
      .send({
        email: 'another@acme.com',
        password: 'StrongPassword123!',
      })
      .expect(403);
  });
});
