import { BadRequestException, Injectable } from '@nestjs/common';
import {
  AccountType,
  BillingCycle,
  InvoiceStatus,
  NormalBalance,
  Prisma,
  SubscriptionStatus,
} from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { ACCOUNT_CODES } from '../accounting/constants/accounts.constants';

const ZERO = new Prisma.Decimal(0);
const MS_PER_DAY = 1000 * 60 * 60 * 24;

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

  /**
   * Trial Balance:
   * Lists every account's cumulative debits, credits, and normal balance as of a date,
   * proving Total Debits === Total Credits.
   */
  async getTrialBalance(tenantId: string, asOfDate: string) {
    const date = new Date(asOfDate);
    date.setHours(23, 59, 59, 999);

    const accounts = await this.prisma.account.findMany({
      where: { tenantId },
      orderBy: { code: 'asc' },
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

    let grandTotalDebit = ZERO;
    let grandTotalCredit = ZERO;

    const accountRows = accounts.map((account) => {
      const sums = sumsByAccountId.get(account.id);
      const debit = sums?.debit ?? ZERO;
      const credit = sums?.credit ?? ZERO;
      const balance =
        account.normalBalance === NormalBalance.DEBIT
          ? debit.minus(credit)
          : credit.minus(debit);

      grandTotalDebit = grandTotalDebit.plus(debit);
      grandTotalCredit = grandTotalCredit.plus(credit);

      return {
        accountId: account.id,
        code: account.code,
        name: account.name,
        type: account.type,
        normalBalance: account.normalBalance,
        totalDebit: decimalToMoneyNumber(debit),
        totalCredit: decimalToMoneyNumber(credit),
        balance: decimalToMoneyNumber(balance),
      };
    });

    return {
      asOfDate,
      accounts: accountRows,
      totals: {
        totalDebit: decimalToMoneyNumber(grandTotalDebit),
        totalCredit: decimalToMoneyNumber(grandTotalCredit),
        isBalanced: grandTotalDebit.equals(grandTotalCredit),
      },
    };
  }

  /**
   * SaaS Metrics:
   * Computes MRR, ARR, subscription counts, churn rate, and AR aging buckets.
   */
  async getSaasMetrics(tenantId: string) {
    const now = new Date();

    const [activeSubscriptions, statusGroups, openInvoices] = await Promise.all(
      [
        this.prisma.subscription.findMany({
          where: { tenantId, status: SubscriptionStatus.ACTIVE },
          include: { plan: { select: { price: true, billingCycle: true } } },
        }),
        this.prisma.subscription.groupBy({
          by: ['status'],
          where: { tenantId },
          _count: { _all: true },
        }),
        this.prisma.invoice.findMany({
          where: {
            tenantId,
            status: {
              in: [
                InvoiceStatus.PENDING,
                InvoiceStatus.PARTIALLY_PAID,
                InvoiceStatus.OVERDUE,
              ],
            },
          },
          include: {
            payments: { select: { amount: true } },
          },
        }),
      ],
    );

    let mrr = ZERO;
    for (const sub of activeSubscriptions) {
      const price = new Prisma.Decimal(sub.plan.price);
      switch (sub.plan.billingCycle) {
        case BillingCycle.MONTHLY:
          mrr = mrr.plus(price);
          break;
        case BillingCycle.QUARTERLY:
          mrr = mrr.plus(price.div(3));
          break;
        case BillingCycle.YEARLY:
          mrr = mrr.plus(price.div(12));
          break;
      }
    }
    const arr = mrr.mul(12);

    const statusCounts: Record<SubscriptionStatus, number> = {
      ACTIVE: 0,
      PAUSED: 0,
      CANCELLED: 0,
      EXPIRED: 0,
    };
    for (const row of statusGroups) {
      statusCounts[row.status] = row._count._all;
    }

    const churnDenominator =
      statusCounts.ACTIVE + statusCounts.PAUSED + statusCounts.CANCELLED;
    const churnRatePercent =
      churnDenominator > 0
        ? Number(((statusCounts.CANCELLED / churnDenominator) * 100).toFixed(2))
        : 0;

    let current = ZERO;
    let days1To30 = ZERO;
    let days31To60 = ZERO;
    let days61Plus = ZERO;

    for (const invoice of openInvoices) {
      const paid = invoice.payments.reduce(
        (sum, p) => sum.plus(p.amount),
        ZERO,
      );
      const outstanding = new Prisma.Decimal(invoice.amount).minus(paid);
      if (outstanding.lte(0)) continue;

      const daysPastDue = Math.floor(
        (now.getTime() - invoice.dueDate.getTime()) / MS_PER_DAY,
      );

      if (daysPastDue <= 0) {
        current = current.plus(outstanding);
      } else if (daysPastDue <= 30) {
        days1To30 = days1To30.plus(outstanding);
      } else if (daysPastDue <= 60) {
        days31To60 = days31To60.plus(outstanding);
      } else {
        days61Plus = days61Plus.plus(outstanding);
      }
    }

    const totalOutstanding = current
      .plus(days1To30)
      .plus(days31To60)
      .plus(days61Plus);

    return {
      mrr: decimalToMoneyNumber(mrr),
      arr: decimalToMoneyNumber(arr),
      subscriptions: {
        active: statusCounts.ACTIVE,
        paused: statusCounts.PAUSED,
        cancelled: statusCounts.CANCELLED,
        expired: statusCounts.EXPIRED,
      },
      churnRatePercent,
      arAging: {
        current: decimalToMoneyNumber(current),
        days1To30: decimalToMoneyNumber(days1To30),
        days31To60: decimalToMoneyNumber(days31To60),
        days61Plus: decimalToMoneyNumber(days61Plus),
        totalOutstanding: decimalToMoneyNumber(totalOutstanding),
      },
    };
  }
}
