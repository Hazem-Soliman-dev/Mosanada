import { ConflictException, NotFoundException } from '@nestjs/common';
import { BillingCycle } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { PlansService } from './plans.service';

describe('PlansService', () => {
  const tenantId = 'tenant-1';

  it('paginates plans and applies optional isActive filter', async () => {
    const findMany = jest.fn().mockResolvedValue([
      {
        id: 'plan-1',
        name: 'Pro',
        billingCycle: BillingCycle.MONTHLY,
        isActive: true,
      },
    ]);
    const count = jest.fn().mockResolvedValue(1);

    const prisma = {
      plan: { findMany, count },
    } as unknown as PrismaService;

    const service = new PlansService(prisma);
    const result = await service.findAll(tenantId, {
      page: 1,
      limit: 10,
      isActive: true,
    });

    expect(findMany).toHaveBeenCalledWith({
      where: { tenantId, isActive: true },
      orderBy: { createdAt: 'desc' },
      skip: 0,
      take: 10,
    });
    expect(result.meta).toEqual({
      total: 1,
      page: 1,
      limit: 10,
      totalPages: 1,
    });
  });

  it('prevents deleting a plan with existing subscriptions and deletes unused plans', async () => {
    const deleteMock = jest.fn().mockResolvedValue({ id: 'plan-1' });
    const prisma = {
      plan: {
        findFirst: jest
          .fn()
          .mockResolvedValueOnce({ id: 'plan-1' })
          .mockResolvedValueOnce({ id: 'plan-1' })
          .mockResolvedValueOnce(null),
        delete: deleteMock,
      },
      subscription: {
        count: jest.fn().mockResolvedValueOnce(2).mockResolvedValueOnce(0),
      },
    } as unknown as PrismaService;

    const service = new PlansService(prisma);

    await expect(service.remove(tenantId, 'plan-1')).rejects.toThrow(
      ConflictException,
    );

    const deleted = await service.remove(tenantId, 'plan-1');
    expect(deleted.id).toBe('plan-1');
    expect(deleteMock).toHaveBeenCalledWith({ where: { id: 'plan-1' } });

    await expect(service.remove(tenantId, 'missing')).rejects.toThrow(
      NotFoundException,
    );
  });
});
