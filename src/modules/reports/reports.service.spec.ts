import { BadRequestException } from '@nestjs/common';
import { AccountType, NormalBalance, Prisma } from '@prisma/client';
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

      // 0.10 + 0.20 = 0.30 cash, 100.00 AR, 100.00 deferred rev, 0.10 equity, 0.30 rev, 0.10 exp
      // Assets = 100.30; Liabilities = 100.00; Equity = 0.10 + (0.30 - 0.10) = 0.30; Total L+E = 100.30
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
});
