import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InvoiceStatus, PaymentMethod, Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import {
  ACCOUNT_CODES,
  JOURNAL_REFERENCE_TYPES,
} from '../accounting/constants/accounts.constants';
import { LedgerService } from '../accounting/ledger.service';
import { CreatePaymentDto } from './dto/payment.dto';

@Injectable()
export class PaymentsService {
  constructor(
    private prisma: PrismaService,
    private ledgerService: LedgerService,
  ) {}

  /**
   * Record a payment against an invoice inside a single transaction.
   * Creates journal entry:
   *   DR  Cash                 $X
   *   CR  Accounts Receivable  $X
   * Updates invoice status to PAID atomically.
   */
  async create(tenantId: string, dto: CreatePaymentDto) {
    const paidAt = dto.paidAt ? new Date(dto.paidAt) : new Date();
    const paymentAmount = new Prisma.Decimal(dto.amount);

    return this.prisma.$transaction(async (tx) => {
      const invoice = await tx.invoice.findFirst({
        where: { id: dto.invoiceId, tenantId },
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
      if (!paymentAmount.equals(invoiceAmount)) {
        throw new BadRequestException(
          `Payment amount (${paymentAmount.toFixed(2)}) must match invoice amount (${invoiceAmount.toFixed(2)})`,
        );
      }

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
          status: { in: [InvoiceStatus.PENDING, InvoiceStatus.OVERDUE] },
        },
        data: {
          status: InvoiceStatus.PAID,
          paidAt,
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

      return payment;
    });
  }

  async findAll(tenantId: string) {
    return this.prisma.payment.findMany({
      where: { tenantId },
      include: { invoice: { include: { customer: true } } },
      orderBy: { createdAt: 'desc' },
    });
  }
}
