import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InvoiceStatus, NormalBalance, Prisma } from '@prisma/client';
import { buildPaginatedResponse } from '../../common/dto/pagination.dto';
import { PrismaService } from '../../prisma/prisma.service';
import {
  ACCOUNT_CODES,
  JOURNAL_REFERENCE_TYPES,
} from './constants/accounts.constants';
import { ListJournalEntriesQueryDto } from './dto/accounting.dto';
import { LedgerService } from './ledger.service';

@Injectable()
export class AccountingService {
  constructor(
    private prisma: PrismaService,
    private ledgerService: LedgerService,
  ) {}

  // ─── Chart of Accounts ──────────────────────────────────

  async getAccounts(tenantId: string) {
    return this.prisma.account.findMany({
      where: { tenantId },
      orderBy: { code: 'asc' },
    });
  }

  // ─── Ledger for One Account ─────────────────────────────

  async getLedger(tenantId: string, accountId: string) {
    const account = await this.prisma.account.findFirst({
      where: { id: accountId, tenantId },
    });
    if (!account) throw new NotFoundException('Account not found');

    const lines = await this.prisma.journalEntryLine.findMany({
      where: {
        accountId,
        journalEntry: { tenantId },
      },
      include: {
        journalEntry: true,
      },
      orderBy: {
        journalEntry: { date: 'asc' },
      },
    });

    let runningBalance = new Prisma.Decimal(0);
    const ledger = lines.map((line) => {
      const debit = new Prisma.Decimal(line.debit);
      const credit = new Prisma.Decimal(line.credit);

      // For DEBIT normal accounts: balance = debits - credits
      // For CREDIT normal accounts: balance = credits - debits
      if (account.normalBalance === NormalBalance.DEBIT) {
        runningBalance = runningBalance.plus(debit).minus(credit);
      } else {
        runningBalance = runningBalance.plus(credit).minus(debit);
      }

      return {
        date: line.journalEntry.date,
        description: line.journalEntry.description,
        debit: line.debit,
        credit: line.credit,
        runningBalance: runningBalance.toFixed(2),
      };
    });

    return {
      account,
      ledger,
      balance: runningBalance.toFixed(2),
    };
  }

  // ─── Journal Entries ────────────────────────────────────

  async getJournalEntries(tenantId: string, query: ListJournalEntriesQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;

    const fromDate = query.from ? new Date(query.from) : undefined;
    const toDate = query.to ? new Date(query.to) : undefined;
    if (toDate) {
      toDate.setHours(23, 59, 59, 999);
    }
    if (fromDate && toDate && fromDate > toDate) {
      throw new BadRequestException(
        'from date must be before or equal to to date',
      );
    }

    const where: Prisma.JournalEntryWhereInput = {
      tenantId,
      ...(query.referenceType ? { referenceType: query.referenceType } : {}),
      ...(fromDate || toDate
        ? {
            date: {
              ...(fromDate ? { gte: fromDate } : {}),
              ...(toDate ? { lte: toDate } : {}),
            },
          }
        : {}),
    };

    const [entries, total] = await Promise.all([
      this.prisma.journalEntry.findMany({
        where,
        include: {
          lines: {
            include: { account: true },
          },
        },
        orderBy: { date: 'desc' },
        skip,
        take: limit,
      }),
      this.prisma.journalEntry.count({ where }),
    ]);

    return buildPaginatedResponse(entries, total, page, limit);
  }

  // ─── Revenue Recognition ───────────────────────────────

  /**
   * End-of-month revenue recognition. IDEMPOTENT.
   * For invoices whose period has ended (periodEnd <= asOfDate) and
   * haven't been recognized yet (no REVENUE_RECOGNITION journal entry),
   * creates:
   *   DR  Deferred Revenue     $X
   *   CR  Subscription Revenue  $X
   */
  async recognizeRevenue(tenantId: string, asOfDate?: string) {
    const recognitionDate = asOfDate ? new Date(asOfDate) : new Date();

    const accounts = await this.ledgerService.getAccountsByCodes(
      this.prisma,
      tenantId,
      [ACCOUNT_CODES.DEFERRED_REVENUE, ACCOUNT_CODES.SUBSCRIPTION_REVENUE],
    );
    const deferredRevenueAccount = accounts[ACCOUNT_CODES.DEFERRED_REVENUE];
    const revenueAccount = accounts[ACCOUNT_CODES.SUBSCRIPTION_REVENUE];

    const invoices = await this.prisma.invoice.findMany({
      where: {
        tenantId,
        periodEnd: { lte: recognitionDate },
        status: { not: InvoiceStatus.VOID },
      },
    });

    const existingRecognitions = await this.prisma.journalEntry.findMany({
      where: {
        tenantId,
        referenceType: JOURNAL_REFERENCE_TYPES.REVENUE_RECOGNITION,
      },
      select: { referenceId: true },
    });
    const recognizedInvoiceIds = new Set(
      existingRecognitions.map((e) => e.referenceId),
    );

    let recognized = 0;
    let skipped = 0;
    let totalAmount = new Prisma.Decimal(0);

    for (const invoice of invoices) {
      if (recognizedInvoiceIds.has(invoice.id)) {
        skipped++;
        continue;
      }

      try {
        await this.prisma.$transaction(async (tx) => {
          await this.ledgerService.postJournalEntry(tx, {
            tenantId,
            date: recognitionDate,
            description: `Revenue recognized for invoice ${invoice.id}`,
            referenceType: JOURNAL_REFERENCE_TYPES.REVENUE_RECOGNITION,
            referenceId: invoice.id,
            lines: [
              {
                accountId: deferredRevenueAccount.id,
                debit: invoice.amount,
              },
              {
                accountId: revenueAccount.id,
                credit: invoice.amount,
              },
            ],
          });
        });

        totalAmount = totalAmount.plus(invoice.amount);
        recognized++;
      } catch (err) {
        if (
          err instanceof Prisma.PrismaClientKnownRequestError &&
          err.code === 'P2002'
        ) {
          skipped++;
          continue;
        }
        throw err;
      }
    }

    return {
      recognized,
      skipped,
      totalAmount: totalAmount.toFixed(2),
    };
  }
}
