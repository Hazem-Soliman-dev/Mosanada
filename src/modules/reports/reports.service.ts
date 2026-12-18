import { BadRequestException, Injectable } from '@nestjs/common';
import { AccountType, NormalBalance, Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { ACCOUNT_CODES } from '../accounting/constants/accounts.constants';

const ZERO = new Prisma.Decimal(0);

function decimalToMoneyNumber(value: Prisma.Decimal): number {
  return Number(value.toFixed(2));
}

@Injectable()
export class ReportsService {
  constructor(private prisma: PrismaService) {}

  /**
   * Income Statement:
   * Calculates revenue and expenses for a given date range using SQL groupBy aggregation.
   */
  async getIncomeStatement(
    tenantId: string,
    startDate: string,
    endDate: string,
  ) {
    const start = new Date(startDate);
    const end = new Date(endDate);
    end.setHours(23, 59, 59, 999);

    if (start > end) {
      throw new BadRequestException(
        'startDate must be before or equal to endDate',
      );
    }

    const accounts = await this.prisma.account.findMany({
      where: {
        tenantId,
        type: { in: [AccountType.REVENUE, AccountType.EXPENSE] },
      },
    });

    const accountIds = accounts.map((a) => a.id);
    const grouped =
      accountIds.length > 0
        ? await this.prisma.journalEntryLine.groupBy({
            by: ['accountId'],
            where: {
              accountId: { in: accountIds },
              journalEntry: {
                tenantId,
                date: { gte: start, lte: end },
              },
            },
            _sum: {
              debit: true,
              credit: true,
            },
          })
        : [];

    const sumsByAccountId = new Map(
      grouped.map((row) => [
        row.accountId,
        {
          debit: new Prisma.Decimal(row._sum.debit ?? 0),
          credit: new Prisma.Decimal(row._sum.credit ?? 0),
        },
      ]),
    );

    let subscriptionRevenue = ZERO;
    let totalRevenue = ZERO;
    let totalExpenses = ZERO;

    for (const account of accounts) {
      const sums = sumsByAccountId.get(account.id);
      if (!sums) continue;

      if (account.type === AccountType.REVENUE) {
        const net = sums.credit.minus(sums.debit);
        totalRevenue = totalRevenue.plus(net);
        if (account.code === ACCOUNT_CODES.SUBSCRIPTION_REVENUE) {
          subscriptionRevenue = subscriptionRevenue.plus(net);
        }
      } else if (account.type === AccountType.EXPENSE) {
        const net = sums.debit.minus(sums.credit);
        totalExpenses = totalExpenses.plus(net);
      }
    }

    const netIncome = totalRevenue.minus(totalExpenses);

    return {
      revenue: {
        subscriptionRevenue: decimalToMoneyNumber(subscriptionRevenue),
        total: decimalToMoneyNumber(totalRevenue),
      },
      expenses: totalExpenses.gt(0)
        ? { total: decimalToMoneyNumber(totalExpenses) }
        : undefined,
      netIncome: decimalToMoneyNumber(netIncome),
    };
  }

  /**
   * Balance Sheet:
   * Calculates account balances as of a given date using a single SQL groupBy query
   * and dynamic AccountType aggregation.
   */
  async getBalanceSheet(tenantId: string, asOfDate: string) {
    const date = new Date(asOfDate);
    date.setHours(23, 59, 59, 999);

    const accounts = await this.prisma.account.findMany({
      where: { tenantId },
    });

    const grouped =
      accounts.length > 0
        ? await this.prisma.journalEntryLine.groupBy({
            by: ['accountId'],
            where: {
              journalEntry: {
                tenantId,
                date: { lte: date },
              },
            },
            _sum: {
              debit: true,
              credit: true,
            },
          })
        : [];

    const sumsByAccountId = new Map(
      grouped.map((row) => [
        row.accountId,
        {
          debit: new Prisma.Decimal(row._sum.debit ?? 0),
          credit: new Prisma.Decimal(row._sum.credit ?? 0),
        },
      ]),
    );

    const balancesByCode = new Map<string, Prisma.Decimal>();
    let totalAssets = ZERO;
    let totalLiabilities = ZERO;
    let explicitEquity = ZERO;
    let totalRevenue = ZERO;
    let totalExpenses = ZERO;

    for (const account of accounts) {
      const sums = sumsByAccountId.get(account.id);
      const debit = sums?.debit ?? ZERO;
      const credit = sums?.credit ?? ZERO;

      const balance =
        account.normalBalance === NormalBalance.DEBIT
          ? debit.minus(credit)
          : credit.minus(debit);

      balancesByCode.set(account.code, balance);

      switch (account.type) {
        case AccountType.ASSET:
          totalAssets = totalAssets.plus(balance);
          break;
        case AccountType.LIABILITY:
          totalLiabilities = totalLiabilities.plus(balance);
          break;
        case AccountType.EQUITY:
          explicitEquity = explicitEquity.plus(balance);
          break;
        case AccountType.REVENUE:
          totalRevenue = totalRevenue.plus(balance);
          break;
        case AccountType.EXPENSE:
          totalExpenses = totalExpenses.plus(balance);
          break;
      }
    }

    const retainedEarnings = totalRevenue.minus(totalExpenses);
    const totalEquity = explicitEquity.plus(retainedEarnings);
    const balanceCheck = totalAssets.equals(totalLiabilities.plus(totalEquity));

    return {
      assets: {
        cash: decimalToMoneyNumber(
          balancesByCode.get(ACCOUNT_CODES.CASH) ?? ZERO,
        ),
        accountsReceivable: decimalToMoneyNumber(
          balancesByCode.get(ACCOUNT_CODES.ACCOUNTS_RECEIVABLE) ?? ZERO,
        ),
        total: decimalToMoneyNumber(totalAssets),
      },
      liabilities: {
        deferredRevenue: decimalToMoneyNumber(
          balancesByCode.get(ACCOUNT_CODES.DEFERRED_REVENUE) ?? ZERO,
        ),
        total: decimalToMoneyNumber(totalLiabilities),
      },
      equity: {
        retainedEarnings: decimalToMoneyNumber(retainedEarnings),
        total: decimalToMoneyNumber(totalEquity),
      },
      balanceCheck,
    };
  }
}
