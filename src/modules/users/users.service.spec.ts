import { ConflictException } from '@nestjs/common';
import { Role } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { UsersService } from './users.service';

describe('UsersService', () => {
  const tenantId = 'tenant-1';

  it('creates a user with normalized email, MEMBER default role, and no password in output', async () => {
    const createMock = jest.fn().mockResolvedValue({
      id: 'user-2',
      tenantId,
      email: 'member@acme.com',
      role: Role.MEMBER,
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
    });

    const prisma = {
      user: {
        findFirst: jest
          .fn()
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce({ id: 'existing' }),
        create: createMock,
      },
    } as unknown as PrismaService;

    const service = new UsersService(prisma);
    const created = await service.create(tenantId, {
      email: ' Member@Acme.COM ',
      password: 'StrongPassword123!',
    });

    expect(created).not.toHaveProperty('password');
    expect(created.email).toBe('member@acme.com');
    expect(created.role).toBe(Role.MEMBER);

    const createCall = (
      createMock.mock.calls as Array<
        [{ data: { email: string; role: Role; password: string } }]
      >
    )[0][0];
    expect(createCall.data.email).toBe('member@acme.com');
    expect(createCall.data.role).toBe(Role.MEMBER);
    expect(createCall.data.password).not.toBe('StrongPassword123!');

    await expect(
      service.create(tenantId, {
        email: 'member@acme.com',
        password: 'StrongPassword123!',
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('returns paginated tenant users', async () => {
    const prisma = {
      user: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'user-1',
            tenantId,
            email: 'admin@acme.com',
            role: Role.ADMIN,
            createdAt: new Date(),
          },
        ]),
        count: jest.fn().mockResolvedValue(1),
      },
    } as unknown as PrismaService;

    const service = new UsersService(prisma);
    const res = await service.findAll(tenantId, { page: 1, limit: 20 });

    expect(res.data).toHaveLength(1);
    expect(res.meta).toEqual({
      total: 1,
      page: 1,
      limit: 20,
      totalPages: 1,
    });
  });
});
