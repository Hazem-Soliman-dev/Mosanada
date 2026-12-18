import { Injectable, NotFoundException } from '@nestjs/common';
import { InvoiceStatus, Prisma, SubscriptionStatus } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import {
  ACCOUNT_CODES,
  JOURNAL_REFERENCE_TYPES,
} from '../accounting/constants/accounts.constants';
import { LedgerService } from '../accounting/ledger.service';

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
   * IDEMPOTENT: Uses the unique constraint [subscriptionId, periodStart, periodEnd]
   * to skip already-generated invoices.
   *
   * For each new invoice, creates a journal entry:
   *   DR  Accounts Receivable  $X
   *   CR  Deferred Revenue     $X
   */
  async generateInvoices(tenantId: string) {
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
      const periodStart = sub.currentPeriodStart;
      const periodEnd = sub.currentPeriodEnd;
      const key = this.periodKey(sub.id, periodStart, periodEnd);

      if (existingKeys.has(key)) {
        skipped++;
        continue;
      }

      try {
        const result = await this.prisma.$transaction(async (tx) => {
          const dueDate = new Date();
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
            date: new Date(),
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

  async findAll(tenantId: string) {
    return this.prisma.invoice.findMany({
      where: { tenantId },
      include: {
        subscription: { include: { plan: true } },
        customer: true,
        payments: true,
      },
      orderBy: { createdAt: 'desc' },
    });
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
    return invoice;
  }

  private periodKey(
    subscriptionId: string,
    periodStart: Date,
    periodEnd: Date,
  ): string {
    return `${subscriptionId}|${periodStart.toISOString()}|${periodEnd.toISOString()}`;
  }
}
