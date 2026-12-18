import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InvoiceStatus, PaymentMethod, Prisma } from '@prisma/client';
import { buildPaginatedResponse } from '../../common/dto/pagination.dto';
import { PrismaService } from '../../prisma/prisma.service';
import {
  ACCOUNT_CODES,
  JOURNAL_REFERENCE_TYPES,
} from '../accounting/constants/accounts.constants';
import { LedgerService } from '../accounting/ledger.service';
import { CreatePaymentDto, ListPaymentsQueryDto } from './dto/payment.dto';

type PaymentWithInvoicePayments = Prisma.PaymentGetPayload<{
  include: {
    invoice: {
      include: {
        payments: {
          select: { amount: true };
        };
      };
    };
  };
}>;

@Injectable()
export class PaymentsService {
  constructor(
    private prisma: PrismaService,
    private ledgerService: LedgerService,
  ) {}

  /**
   * Record a full or partial payment against an invoice inside a single transaction.
   * Supports Idempotency-Key replay protection.
   * Creates journal entry:
   *   DR  Cash                 $X
   *   CR  Accounts Receivable  $X
   * Updates invoice status to PARTIALLY_PAID or PAID atomically.
   */
  async create(
    tenantId: string,
    dto: CreatePaymentDto,
    idempotencyKey?: string,
  ) {
    const paidAt = dto.paidAt ? new Date(dto.paidAt) : new Date();
    const paymentAmount = new Prisma.Decimal(dto.amount);
    const normalizedKey = idempotencyKey?.trim() || undefined;

    try {
      return await this.prisma.$transaction(async (tx) => {
        if (normalizedKey) {
          const existing = await tx.payment.findUnique({
            where: {
              tenantId_idempotencyKey: {
                tenantId,
                idempotencyKey: normalizedKey,
              },
            },
            include: {
              invoice: {
                include: {
                  payments: { select: { amount: true } },
                },
              },
            },
          });

          if (existing) {
            return this.attachPaymentBalances(existing);
          }
        }

        const invoice = await tx.invoice.findFirst({
          where: { id: dto.invoiceId, tenantId },
          include: {
            payments: { select: { amount: true } },
          },
        });
        if (!invoice) {
          throw new NotFoundException('Invoice not found');
        }
        if (invoice.status === InvoiceStatus.PAID) {
          throw new BadRequestException('Invoice is already paid');
        }
        if (invoice.status === InvoiceStatus.VOID) {
          throw new BadRequestException(
            'Cannot record payment for a voided invoice',
          );
        }

        const invoiceAmount = new Prisma.Decimal(invoice.amount);
        const alreadyPaid = invoice.payments.reduce(
          (sum, p) => sum.plus(p.amount),
          new Prisma.Decimal(0),
        );
        const remainingBefore = invoiceAmount.minus(alreadyPaid);

        if (paymentAmount.gt(remainingBefore)) {
          throw new BadRequestException(
            `Payment amount (${paymentAmount.toFixed(2)}) exceeds remaining balance (${remainingBefore.toFixed(2)})`,
          );
        }

        const newTotalPaid = alreadyPaid.plus(paymentAmount);
        const isFullyPaid = newTotalPaid.equals(invoiceAmount);
        const nextStatus = isFullyPaid
          ? InvoiceStatus.PAID
          : InvoiceStatus.PARTIALLY_PAID;

        const accounts = await this.ledgerService.getAccountsByCodes(
          tx,
          tenantId,
          [ACCOUNT_CODES.CASH, ACCOUNT_CODES.ACCOUNTS_RECEIVABLE],
        );
        const cashAccount = accounts[ACCOUNT_CODES.CASH];
        const arAccount = accounts[ACCOUNT_CODES.ACCOUNTS_RECEIVABLE];

        const claimed = await tx.invoice.updateMany({
          where: {
            id: invoice.id,
            tenantId,
            status: {
              in: [
                InvoiceStatus.PENDING,
                InvoiceStatus.PARTIALLY_PAID,
                InvoiceStatus.OVERDUE,
              ],
            },
          },
          data: {
            status: nextStatus,
            ...(isFullyPaid ? { paidAt } : {}),
          },
        });
        if (claimed.count === 0) {
          throw new BadRequestException(
            'Invoice is already paid or cannot be paid',
          );
        }

        const payment = await tx.payment.create({
          data: {
            tenantId,
            invoiceId: invoice.id,
            amount: paymentAmount,
            method: dto.method ?? PaymentMethod.BANK_TRANSFER,
            paidAt,
            ...(normalizedKey ? { idempotencyKey: normalizedKey } : {}),
          },
          include: { invoice: true },
        });

        await this.ledgerService.postJournalEntry(tx, {
          tenantId,
          date: paidAt,
          description: `Payment received for invoice ${invoice.id}`,
          referenceType: JOURNAL_REFERENCE_TYPES.PAYMENT,
          referenceId: payment.id,
          lines: [
            {
              accountId: cashAccount.id,
              debit: paymentAmount,
            },
            {
              accountId: arAccount.id,
              credit: paymentAmount,
            },
          ],
        });

        return {
          ...payment,
          amountPaid: newTotalPaid.toFixed(2),
          remainingBalance: invoiceAmount.minus(newTotalPaid).toFixed(2),
        };
      });
    } catch (err) {
      if (
        normalizedKey &&
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2002'
      ) {
        const existing = await this.prisma.payment.findUnique({
          where: {
            tenantId_idempotencyKey: {
              tenantId,
              idempotencyKey: normalizedKey,
            },
          },
          include: {
            invoice: {
              include: {
                payments: { select: { amount: true } },
              },
            },
          },
        });
        if (existing) {
          return this.attachPaymentBalances(existing);
        }
      }
      throw err;
    }
  }

  async findAll(tenantId: string, query: ListPaymentsQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;

    const where: Prisma.PaymentWhereInput = {
      tenantId,
      ...(query.invoiceId ? { invoiceId: query.invoiceId } : {}),
      ...(query.method ? { method: query.method } : {}),
    };

    const [payments, total] = await Promise.all([
      this.prisma.payment.findMany({
        where,
        include: { invoice: { include: { customer: true } } },
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
      this.prisma.payment.count({ where }),
    ]);

    return buildPaginatedResponse(payments, total, page, limit);
  }

  private attachPaymentBalances(payment: PaymentWithInvoicePayments) {
    const invoiceAmount = new Prisma.Decimal(payment.invoice.amount);
    const totalPaid = payment.invoice.payments.reduce(
      (sum, p) => sum.plus(p.amount),
      new Prisma.Decimal(0),
    );
    const remaining = invoiceAmount.minus(totalPaid);
    const { payments: _payments, ...invoiceWithoutPayments } = payment.invoice;
    void _payments;

    return {
      ...payment,
      invoice: invoiceWithoutPayments,
      amountPaid: totalPaid.toFixed(2),
      remainingBalance: remaining.toFixed(2),
    };
  }
}
