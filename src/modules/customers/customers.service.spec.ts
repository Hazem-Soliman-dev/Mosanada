import { ConflictException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { CustomersService } from './customers.service';

describe('CustomersService', () => {
  const tenantId = 'tenant-1';

  it('normalizes customer email on create and rejects duplicates', async () => {
    const createMock = jest.fn().mockResolvedValue({
      id: 'cust-1',
      email: 'john@example.com',
    });
    const prisma = {
      customer: {
        findUnique: jest
          .fn()
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce({ id: 'cust-1' }),
        create: createMock,
      },
    } as unknown as PrismaService;

    const service = new CustomersService(prisma);
    await service.create(tenantId, {
      name: 'John Doe',
      email: '  John@Example.COM ',
    });

    expect(createMock).toHaveBeenCalledWith({
      data: {
        tenantId,
        name: 'John Doe',
        email: 'john@example.com',
        phone: undefined,
      },
    });

    await expect(
      service.create(tenantId, {
        name: 'John Doe',
        email: 'john@example.com',
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('prevents deleting a customer with subscriptions or invoices', async () => {
    const deleteMock = jest.fn().mockResolvedValue({ id: 'cust-1' });
    const prisma = {
      customer: {
        findFirst: jest.fn().mockResolvedValue({ id: 'cust-1' }),
        delete: deleteMock,
      },
      subscription: {
        count: jest.fn().mockResolvedValueOnce(1).mockResolvedValueOnce(0),
      },
      invoice: {
        count: jest.fn().mockResolvedValueOnce(0).mockResolvedValueOnce(0),
      },
    } as unknown as PrismaService;

    const service = new CustomersService(prisma);

    await expect(service.remove(tenantId, 'cust-1')).rejects.toThrow(
      ConflictException,
    );

    const deleted = await service.remove(tenantId, 'cust-1');
    expect(deleted.id).toBe('cust-1');
    expect(deleteMock).toHaveBeenCalledWith({ where: { id: 'cust-1' } });
  });
});
