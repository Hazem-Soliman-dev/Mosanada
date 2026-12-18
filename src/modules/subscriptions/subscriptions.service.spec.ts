import { BadRequestException, NotFoundException } from '@nestjs/common';
import { BillingCycle, SubscriptionStatus } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { SubscriptionsService } from './subscriptions.service';

describe('SubscriptionsService', () => {
  const tenantId = 'tenant-1';

  describe('create', () => {
    it('calculates safe periodEnd and creates an ACTIVE subscription', async () => {
      const createMock = jest.fn().mockResolvedValue({
        id: 'sub-1',
        status: SubscriptionStatus.ACTIVE,
      });
      const prisma = {
        customer: { findFirst: jest.fn().mockResolvedValue({ id: 'cust-1' }) },
        plan: {
          findFirst: jest.fn().mockResolvedValue({
            id: 'plan-1',
            billingCycle: BillingCycle.MONTHLY,
            isActive: true,
          }),
        },
        subscription: { create: createMock },
      } as unknown as PrismaService;

      const service = new SubscriptionsService(prisma);
      await service.create(tenantId, {
        customerId: 'cust-1',
        planId: 'plan-1',
        startDate: '2025-01-31T00:00:00.000Z',
      });

      const createArgs = (
        createMock.mock.calls as Array<
          [
            {
              data: {
                currentPeriodStart: Date;
                currentPeriodEnd: Date;
                status: SubscriptionStatus;
              };
            },
          ]
        >
      )[0][0];

      expect(createArgs.data.status).toBe(SubscriptionStatus.ACTIVE);
      expect(createArgs.data.currentPeriodStart.toISOString()).toBe(
        '2025-01-31T00:00:00.000Z',
      );
      expect(createArgs.data.currentPeriodEnd.toISOString()).toBe(
        '2025-02-27T23:59:59.999Z',
      );
    });

    it('throws NotFoundException if customer or active plan is missing', async () => {
      const prismaMissingCustomer = {
        customer: { findFirst: jest.fn().mockResolvedValue(null) },
      } as unknown as PrismaService;
      await expect(
        new SubscriptionsService(prismaMissingCustomer).create(tenantId, {
          customerId: 'cust-1',
          planId: 'plan-1',
        }),
      ).rejects.toThrow(NotFoundException);

      const prismaMissingPlan = {
        customer: { findFirst: jest.fn().mockResolvedValue({ id: 'cust-1' }) },
        plan: { findFirst: jest.fn().mockResolvedValue(null) },
      } as unknown as PrismaService;
      await expect(
        new SubscriptionsService(prismaMissingPlan).create(tenantId, {
          customerId: 'cust-1',
          planId: 'plan-1',
        }),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('lifecycle transitions', () => {
    it('pauses an ACTIVE subscription and rejects non-ACTIVE', async () => {
      const updateMock = jest
        .fn()
        .mockResolvedValue({ id: 'sub-1', status: SubscriptionStatus.PAUSED });
      const prisma = {
        subscription: {
          findFirst: jest
            .fn()
            .mockResolvedValueOnce({
              id: 'sub-1',
              status: SubscriptionStatus.ACTIVE,
            })
            .mockResolvedValueOnce({
              id: 'sub-1',
              status: SubscriptionStatus.PAUSED,
            }),
          update: updateMock,
        },
      } as unknown as PrismaService;

      const service = new SubscriptionsService(prisma);
      const paused = await service.pause(tenantId, 'sub-1');
      expect(paused.status).toBe(SubscriptionStatus.PAUSED);

      await expect(service.pause(tenantId, 'sub-1')).rejects.toThrow(
        BadRequestException,
      );
    });

    it('resumes a PAUSED subscription and rejects non-PAUSED', async () => {
      const updateMock = jest
        .fn()
        .mockResolvedValue({ id: 'sub-1', status: SubscriptionStatus.ACTIVE });
      const prisma = {
        subscription: {
          findFirst: jest
            .fn()
            .mockResolvedValueOnce({
              id: 'sub-1',
              status: SubscriptionStatus.PAUSED,
            })
            .mockResolvedValueOnce({
              id: 'sub-1',
              status: SubscriptionStatus.ACTIVE,
            }),
          update: updateMock,
        },
      } as unknown as PrismaService;

      const service = new SubscriptionsService(prisma);
      const resumed = await service.resume(tenantId, 'sub-1');
      expect(resumed.status).toBe(SubscriptionStatus.ACTIVE);

      await expect(service.resume(tenantId, 'sub-1')).rejects.toThrow(
        BadRequestException,
      );
    });

    it('changes plan on ACTIVE/PAUSED and rejects CANCELLED, same plan, or missing target plan', async () => {
      const updateMock = jest
        .fn()
        .mockResolvedValue({ id: 'sub-1', planId: 'plan-2' });
      const prisma = {
        subscription: {
          findFirst: jest
            .fn()
            .mockResolvedValueOnce({
              id: 'sub-1',
              status: SubscriptionStatus.ACTIVE,
              planId: 'plan-1',
            })
            .mockResolvedValueOnce({
              id: 'sub-1',
              status: SubscriptionStatus.CANCELLED,
              planId: 'plan-1',
            })
            .mockResolvedValueOnce({
              id: 'sub-1',
              status: SubscriptionStatus.ACTIVE,
              planId: 'plan-1',
            })
            .mockResolvedValueOnce({
              id: 'sub-1',
              status: SubscriptionStatus.ACTIVE,
              planId: 'plan-1',
            }),
          update: updateMock,
        },
        plan: {
          findFirst: jest
            .fn()
            .mockResolvedValueOnce({ id: 'plan-2', isActive: true })
            .mockResolvedValueOnce(null),
        },
      } as unknown as PrismaService;

      const service = new SubscriptionsService(prisma);

      const changed = await service.changePlan(tenantId, 'sub-1', 'plan-2');
      expect(changed.planId).toBe('plan-2');

      await expect(
        service.changePlan(tenantId, 'sub-1', 'plan-2'),
      ).rejects.toThrow(BadRequestException);

      await expect(
        service.changePlan(tenantId, 'sub-1', 'plan-1'),
      ).rejects.toThrow(BadRequestException);

      await expect(
        service.changePlan(tenantId, 'sub-1', 'plan-missing'),
      ).rejects.toThrow(NotFoundException);
    });

    it('cancels an active subscription and rejects already cancelled', async () => {
      const prisma = {
        subscription: {
          findFirst: jest
            .fn()
            .mockResolvedValueOnce({
              id: 'sub-1',
              status: SubscriptionStatus.ACTIVE,
            })
            .mockResolvedValueOnce({
              id: 'sub-1',
              status: SubscriptionStatus.CANCELLED,
            }),
          update: jest.fn().mockResolvedValue({
            id: 'sub-1',
            status: SubscriptionStatus.CANCELLED,
          }),
        },
      } as unknown as PrismaService;

      const service = new SubscriptionsService(prisma);
      const cancelled = await service.cancel(tenantId, 'sub-1');
      expect(cancelled.status).toBe(SubscriptionStatus.CANCELLED);

      await expect(service.cancel(tenantId, 'sub-1')).rejects.toThrow(
        BadRequestException,
      );
    });
  });
});
