import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InvoiceStatus, Prisma, SubscriptionStatus } from '@prisma/client';
import { buildPaginatedResponse } from '../../common/dto/pagination.dto';
import { advancePeriod } from '../../common/utils/billing-period.util';
import { PrismaService } from '../../prisma/prisma.service';
import {
  ACCOUNT_CODES,
  JOURNAL_REFERENCE_TYPES,
} from '../accounting/constants/accounts.constants';
import { LedgerService } from '../accounting/ledger.service';
import { ListInvoicesQueryDto } from './dto/invoice.dto';

type GeneratedInvoiceWithRelations = Prisma.InvoiceGetPayload<{
  include: { subscription: true; customer: true };
}>;

@Injectable()
export class InvoicesService {
  constructor(
    private prisma: PrismaService,
    private ledgerService: LedgerService,
  ) {}

  /**
   * Generate invoices for all active subscriptions in the tenant.
   * Automatically rolls expired subscriptions forward to the next billing cycle
   * when an invoice already exists for the current period.
   * IDEMPOTENT: Uses the unique constraint [subscriptionId, periodStart, periodEnd].
   *
   * For each new invoice, creates a journal entry:
   *   DR  Accounts Receivable  $X
   *   CR  Deferred Revenue     $X
   */
  async generateInvoices(tenantId: string, asOfDate?: string) {
    const billingDate = asOfDate ? new Date(asOfDate) : new Date();

    const activeSubscriptions = await this.prisma.subscription.findMany({
      where: { tenantId, status: SubscriptionStatus.ACTIVE },
      include: { plan: true },
    });

    if (activeSubscriptions.length === 0) {
      return { generated: 0, skipped: 0, invoices: [] };
    }

    const accounts = await this.ledgerService.getAccountsByCodes(
      this.prisma,
      tenantId,
      [ACCOUNT_CODES.ACCOUNTS_RECEIVABLE, ACCOUNT_CODES.DEFERRED_REVENUE],
    );
    const arAccount = accounts[ACCOUNT_CODES.ACCOUNTS_RECEIVABLE];
    const deferredRevenueAccount = accounts[ACCOUNT_CODES.DEFERRED_REVENUE];

    const existingInvoices = await this.prisma.invoice.findMany({
      where: {
        tenantId,
        subscriptionId: { in: activeSubscriptions.map((s) => s.id) },
      },
      select: {
        subscriptionId: true,
        periodStart: true,
        periodEnd: true,
      },
    });

    const existingKeys = new Set(
      existingInvoices.map((inv) =>
        this.periodKey(inv.subscriptionId, inv.periodStart, inv.periodEnd),
      ),
    );

    let generated = 0;
    let skipped = 0;
    const newInvoices: GeneratedInvoiceWithRelations[] = [];

    for (const sub of activeSubscriptions) {
      let periodStart = sub.currentPeriodStart;
      let periodEnd = sub.currentPeriodEnd;
      let periodAdvanced = false;

      while (
        existingKeys.has(this.periodKey(sub.id, periodStart, periodEnd)) &&
        periodEnd < billingDate
      ) {
        const nextPeriod = advancePeriod(periodEnd, sub.plan.billingCycle);
        periodStart = nextPeriod.periodStart;
        periodEnd = nextPeriod.periodEnd;
        periodAdvanced = true;
      }

      const key = this.periodKey(sub.id, periodStart, periodEnd);
      if (existingKeys.has(key)) {
        skipped++;
        continue;
      }

      try {
        const result = await this.prisma.$transaction(async (tx) => {
          if (periodAdvanced) {
            await tx.subscription.update({
              where: { id: sub.id },
              data: {
                currentPeriodStart: periodStart,
                currentPeriodEnd: periodEnd,
              },
            });
          }

          const dueDate = new Date(billingDate);
          dueDate.setDate(dueDate.getDate() + 15);

          const invoice = await tx.invoice.create({
            data: {
              tenantId,
              subscriptionId: sub.id,
              customerId: sub.customerId,
              amount: sub.plan.price,
              status: InvoiceStatus.PENDING,
              periodStart,
              periodEnd,
              dueDate,
            },
            include: { subscription: true, customer: true },
          });

          await this.ledgerService.postJournalEntry(tx, {
            tenantId,
            date: billingDate,
            description: `Invoice generated for subscription ${sub.id}`,
            referenceType: JOURNAL_REFERENCE_TYPES.INVOICE,
            referenceId: invoice.id,
            lines: [
              {
                accountId: arAccount.id,
                debit: sub.plan.price,
              },
              {
                accountId: deferredRevenueAccount.id,
                credit: sub.plan.price,
              },
            ],
          });

          return invoice;
        });

        existingKeys.add(key);
        newInvoices.push(result);
        generated++;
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

    return { generated, skipped, invoices: newInvoices };
  }

  /**
   * Void an unpaid invoice and post an immutable reversing journal entry:
   *   DR  Deferred Revenue     $X
   *   CR  Accounts Receivable  $X
   */
  async voidInvoice(tenantId: string, id: string) {
    return this.prisma.$transaction(async (tx) => {
      const invoice = await tx.invoice.findFirst({
        where: { id, tenantId },
        include: { payments: { select: { id: true } } },
      });
      if (!invoice) {
        throw new NotFoundException('Invoice not found');
      }
      if (invoice.status === InvoiceStatus.VOID) {
        throw new BadRequestException('Invoice is already voided');
      }
      if (
        invoice.status === InvoiceStatus.PAID ||
        invoice.status === InvoiceStatus.PARTIALLY_PAID ||
        invoice.payments.length > 0
      ) {
        throw new BadRequestException(
          'Cannot void an invoice with recorded payments',
        );
      }

      const existingRecognition = await tx.journalEntry.findUnique({
        where: {
          tenantId_referenceType_referenceId: {
            tenantId,
            referenceType: JOURNAL_REFERENCE_TYPES.REVENUE_RECOGNITION,
            referenceId: invoice.id,
          },
        },
      });
      if (existingRecognition) {
        throw new BadRequestException(
          'Cannot void an invoice whose revenue has already been recognized',
        );
      }

      const updated = await tx.invoice.updateMany({
        where: {
          id: invoice.id,
          tenantId,
          status: { in: [InvoiceStatus.PENDING, InvoiceStatus.OVERDUE] },
        },
        data: { status: InvoiceStatus.VOID },
      });
      if (updated.count === 0) {
        throw new BadRequestException('Invoice cannot be voided');
      }

      const accounts = await this.ledgerService.getAccountsByCodes(
        tx,
        tenantId,
        [ACCOUNT_CODES.DEFERRED_REVENUE, ACCOUNT_CODES.ACCOUNTS_RECEIVABLE],
      );

      await this.ledgerService.postJournalEntry(tx, {
        tenantId,
        date: new Date(),
        description: `Voided invoice ${invoice.id}`,
        referenceType: JOURNAL_REFERENCE_TYPES.INVOICE_VOID,
        referenceId: invoice.id,
        lines: [
          {
            accountId: accounts[ACCOUNT_CODES.DEFERRED_REVENUE].id,
            debit: invoice.amount,
          },
          {
            accountId: accounts[ACCOUNT_CODES.ACCOUNTS_RECEIVABLE].id,
            credit: invoice.amount,
          },
        ],
      });

      return tx.invoice.findUnique({
        where: { id: invoice.id },
        include: {
          subscription: { include: { plan: true } },
          customer: true,
          payments: true,
        },
      });
    });
  }

  async markOverdueInvoices(tenantId: string, asOfDate?: string) {
    const cutoff = asOfDate ? new Date(asOfDate) : new Date();
    const result = await this.prisma.invoice.updateMany({
      where: {
        tenantId,
        status: {
          in: [InvoiceStatus.PENDING, InvoiceStatus.PARTIALLY_PAID],
        },
        dueDate: { lt: cutoff },
      },
      data: { status: InvoiceStatus.OVERDUE },
    });

    return {
      markedOverdue: result.count,
      asOfDate: cutoff.toISOString(),
    };
  }

  async findAll(tenantId: string, query: ListInvoicesQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;

    const where: Prisma.InvoiceWhereInput = {
      tenantId,
      ...(query.status ? { status: query.status } : {}),
      ...(query.customerId ? { customerId: query.customerId } : {}),
    };

    const [invoices, total] = await Promise.all([
      this.prisma.invoice.findMany({
        where,
        include: {
          subscription: { include: { plan: true } },
          customer: true,
          payments: true,
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
      this.prisma.invoice.count({ where }),
    ]);

    return buildPaginatedResponse(
      invoices.map((inv) => this.withBalanceSummary(inv)),
      total,
      page,
      limit,
    );
  }

  async findOne(tenantId: string, id: string) {
    const invoice = await this.prisma.invoice.findFirst({
      where: { id, tenantId },
      include: {
        subscription: { include: { plan: true } },
        customer: true,
        payments: true,
      },
    });
    if (!invoice) throw new NotFoundException('Invoice not found');
    return this.withBalanceSummary(invoice);
  }

  private withBalanceSummary<
    T extends {
      amount: Prisma.Decimal;
      payments: Array<{ amount: Prisma.Decimal }>;
    },
  >(invoice: T) {
    const invoiceAmount = new Prisma.Decimal(invoice.amount);
    const amountPaid = invoice.payments.reduce(
      (sum, p) => sum.plus(p.amount),
      new Prisma.Decimal(0),
    );
    const remainingBalance = invoiceAmount.minus(amountPaid);

    return {
      ...invoice,
      amountPaid: amountPaid.toFixed(2),
      remainingBalance: remainingBalance.toFixed(2),
    };
  }

  private periodKey(
    subscriptionId: string,
    periodStart: Date,
    periodEnd: Date,
  ): string {
    return `${subscriptionId}|${periodStart.toISOString()}|${periodEnd.toISOString()}`;
  }
}
