import { BadRequestException } from '@nestjs/common';
import {
  AccountType,
  BillingCycle,
  NormalBalance,
  Prisma,
  SubscriptionStatus,
} from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { ACCOUNT_CODES } from '../accounting/constants/accounts.constants';
import { ReportsService } from './reports.service';

describe('ReportsService', () => {
  const tenantId = 'tenant-1';

  describe('getIncomeStatement', () => {
    it('throws BadRequestException when startDate is after endDate', async () => {
      const prisma = {} as unknown as PrismaService;
      const service = new ReportsService(prisma);

      await expect(
        service.getIncomeStatement(tenantId, '2026-12-31', '2026-01-01'),
      ).rejects.toThrow(BadRequestException);
    });

    it('aggregates revenue and expenses with single groupBy and Decimal precision', async () => {
      const accountFindMany = jest.fn().mockResolvedValue([
        {
          id: 'acc-rev',
          code: ACCOUNT_CODES.SUBSCRIPTION_REVENUE,
          type: AccountType.REVENUE,
          normalBalance: NormalBalance.CREDIT,
        },
        {
          id: 'acc-exp',
          code: '5001',
          type: AccountType.EXPENSE,
          normalBalance: NormalBalance.DEBIT,
        },
      ]);
      const lineGroupBy = jest.fn().mockResolvedValue([
        {
          accountId: 'acc-rev',
          _sum: {
            debit: new Prisma.Decimal('0.00'),
            credit: new Prisma.Decimal('0.30'),
          },
        },
        {
          accountId: 'acc-exp',
          _sum: {
            debit: new Prisma.Decimal('0.10'),
            credit: new Prisma.Decimal('0.00'),
          },
        },
      ]);

      const prisma = {
        account: { findMany: accountFindMany },
        journalEntryLine: { groupBy: lineGroupBy },
      } as unknown as PrismaService;
      const service = new ReportsService(prisma);

      const report = await service.getIncomeStatement(
        tenantId,
        '2026-01-01',
        '2026-12-31',
      );

      expect(lineGroupBy).toHaveBeenCalledTimes(1);
      expect(report).toEqual({
        revenue: {
          subscriptionRevenue: 0.3,
          total: 0.3,
        },
        expenses: { total: 0.1 },
        netIncome: 0.2,
      });
    });
  });

  describe('getBalanceSheet', () => {
    it('aggregates all account types in one groupBy and satisfies Assets = Liabilities + Equity', async () => {
      const accounts = [
        {
          id: 'acc-cash',
          code: ACCOUNT_CODES.CASH,
          type: AccountType.ASSET,
          normalBalance: NormalBalance.DEBIT,
        },
        {
          id: 'acc-ar',
          code: ACCOUNT_CODES.ACCOUNTS_RECEIVABLE,
          type: AccountType.ASSET,
          normalBalance: NormalBalance.DEBIT,
        },
        {
          id: 'acc-def',
          code: ACCOUNT_CODES.DEFERRED_REVENUE,
          type: AccountType.LIABILITY,
          normalBalance: NormalBalance.CREDIT,
        },
        {
          id: 'acc-eq',
          code: '3001',
          type: AccountType.EQUITY,
          normalBalance: NormalBalance.CREDIT,
        },
        {
          id: 'acc-rev',
          code: ACCOUNT_CODES.SUBSCRIPTION_REVENUE,
          type: AccountType.REVENUE,
          normalBalance: NormalBalance.CREDIT,
        },
        {
          id: 'acc-exp',
          code: '5001',
          type: AccountType.EXPENSE,
          normalBalance: NormalBalance.DEBIT,
        },
      ];

      const lineGroupBy = jest.fn().mockResolvedValue([
        {
          accountId: 'acc-cash',
          _sum: {
            debit: new Prisma.Decimal('0.30'),
            credit: new Prisma.Decimal('0.00'),
          },
        },
        {
          accountId: 'acc-ar',
          _sum: {
            debit: new Prisma.Decimal('100.00'),
            credit: new Prisma.Decimal('0.00'),
          },
        },
        {
          accountId: 'acc-def',
          _sum: {
            debit: new Prisma.Decimal('0.00'),
            credit: new Prisma.Decimal('100.00'),
          },
        },
        {
          accountId: 'acc-eq',
          _sum: {
            debit: new Prisma.Decimal('0.00'),
            credit: new Prisma.Decimal('0.10'),
          },
        },
        {
          accountId: 'acc-rev',
          _sum: {
            debit: new Prisma.Decimal('0.00'),
            credit: new Prisma.Decimal('0.30'),
          },
        },
        {
          accountId: 'acc-exp',
          _sum: {
            debit: new Prisma.Decimal('0.10'),
            credit: new Prisma.Decimal('0.00'),
          },
        },
      ]);

      const prisma = {
        account: { findMany: jest.fn().mockResolvedValue(accounts) },
        journalEntryLine: { groupBy: lineGroupBy },
      } as unknown as PrismaService;
      const service = new ReportsService(prisma);

      const sheet = await service.getBalanceSheet(tenantId, '2026-12-31');

      expect(lineGroupBy).toHaveBeenCalledTimes(1);
      expect(sheet).toEqual({
        assets: {
          cash: 0.3,
          accountsReceivable: 100,
          total: 100.3,
        },
        liabilities: {
          deferredRevenue: 100,
          total: 100,
        },
        equity: {
          retainedEarnings: 0.2,
          total: 0.3,
        },
        balanceCheck: true,
      });
    });
  });

  describe('getTrialBalance', () => {
    it('returns per-account totals and confirms totalDebit === totalCredit', async () => {
      const accounts = [
        {
          id: 'acc-cash',
          code: ACCOUNT_CODES.CASH,
          name: 'Cash',
          type: AccountType.ASSET,
          normalBalance: NormalBalance.DEBIT,
        },
        {
          id: 'acc-rev',
          code: ACCOUNT_CODES.SUBSCRIPTION_REVENUE,
          name: 'Subscription Revenue',
          type: AccountType.REVENUE,
          normalBalance: NormalBalance.CREDIT,
        },
      ];

      const lineGroupBy = jest.fn().mockResolvedValue([
        {
          accountId: 'acc-cash',
          _sum: {
            debit: new Prisma.Decimal('500.00'),
            credit: new Prisma.Decimal('0.00'),
          },
        },
        {
          accountId: 'acc-rev',
          _sum: {
            debit: new Prisma.Decimal('0.00'),
            credit: new Prisma.Decimal('500.00'),
          },
        },
      ]);

      const prisma = {
        account: { findMany: jest.fn().mockResolvedValue(accounts) },
        journalEntryLine: { groupBy: lineGroupBy },
      } as unknown as PrismaService;
      const service = new ReportsService(prisma);

      const result = await service.getTrialBalance(tenantId, '2026-12-31');

      expect(result.totals).toEqual({
        totalDebit: 500,
        totalCredit: 500,
        isBalanced: true,
      });
      expect(result.accounts).toHaveLength(2);
    });
  });

  describe('getSaasMetrics', () => {
    it('computes MRR, ARR, churn rate, and AR aging buckets', async () => {
      const now = Date.now();
      const dayMs = 1000 * 60 * 60 * 24;

      const prisma = {
        subscription: {
          findMany: jest.fn().mockResolvedValue([
            {
              plan: {
                price: new Prisma.Decimal('100.00'),
                billingCycle: BillingCycle.MONTHLY,
              },
            },
            {
              plan: {
                price: new Prisma.Decimal('300.00'),
                billingCycle: BillingCycle.QUARTERLY,
              },
            },
            {
              plan: {
                price: new Prisma.Decimal('1200.00'),
                billingCycle: BillingCycle.YEARLY,
              },
            },
          ]),
          groupBy: jest.fn().mockResolvedValue([
            { status: SubscriptionStatus.ACTIVE, _count: { _all: 3 } },
            { status: SubscriptionStatus.CANCELLED, _count: { _all: 1 } },
          ]),
        },
        invoice: {
          findMany: jest.fn().mockResolvedValue([
            {
              amount: new Prisma.Decimal('100.00'),
              dueDate: new Date(now + 5 * dayMs),
              payments: [],
            },
            {
              amount: new Prisma.Decimal('200.00'),
              dueDate: new Date(now - 10 * dayMs),
              payments: [{ amount: new Prisma.Decimal('50.00') }],
            },
            {
              amount: new Prisma.Decimal('300.00'),
              dueDate: new Date(now - 45 * dayMs),
              payments: [],
            },
            {
              amount: new Prisma.Decimal('400.00'),
              dueDate: new Date(now - 90 * dayMs),
              payments: [],
            },
          ]),
        },
      } as unknown as PrismaService;

      const service = new ReportsService(prisma);
      const metrics = await service.getSaasMetrics(tenantId);

      // MRR = 100 + (300/3) + (1200/12) = 300; ARR = 3600
      expect(metrics.mrr).toBe(300);
      expect(metrics.arr).toBe(3600);
      expect(metrics.subscriptions).toEqual({
        active: 3,
        paused: 0,
        cancelled: 1,
        expired: 0,
      });
      expect(metrics.churnRatePercent).toBe(25);
      expect(metrics.arAging).toEqual({
        current: 100,
        days1To30: 150,
        days31To60: 300,
        days61Plus: 400,
        totalOutstanding: 950,
      });
    });
  });
});
