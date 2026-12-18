import { BadRequestException, NotFoundException } from '@nestjs/common';
import {
  AccountType,
  InvoiceStatus,
  NormalBalance,
  PaymentMethod,
  Prisma,
} from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { ACCOUNT_CODES } from '../accounting/constants/accounts.constants';
import { LedgerService } from '../accounting/ledger.service';
import { PaymentsService } from './payments.service';

describe('PaymentsService', () => {
  const tenantId = 'tenant-1';
  const invoiceId = 'inv-1';

  const cashAccount = {
    id: 'acc-cash',
    tenantId,
    code: ACCOUNT_CODES.CASH,
    name: 'Cash',
    type: AccountType.ASSET,
    normalBalance: NormalBalance.DEBIT,
    createdAt: new Date(),
    updatedAt: new Date(),
  };
  const arAccount = {
    id: 'acc-ar',
    tenantId,
    code: ACCOUNT_CODES.ACCOUNTS_RECEIVABLE,
    name: 'Accounts Receivable',
    type: AccountType.ASSET,
    normalBalance: NormalBalance.DEBIT,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  function createService(txOverrides: Record<string, unknown>) {
    const tx = {
      invoice: {
        findFirst: jest.fn(),
        updateMany: jest.fn(),
        ...(txOverrides.invoice as Record<string, unknown>),
      },
      payment: {
        findUnique: jest.fn().mockResolvedValue(null),
        create: jest.fn(),
        ...(txOverrides.payment as Record<string, unknown>),
      },
      account: {
        findMany: jest.fn().mockResolvedValue([cashAccount, arAccount]),
      },
      journalEntry: {
        create: jest.fn().mockResolvedValue({ id: 'je-1', lines: [] }),
      },
    };

    const prisma = {
      $transaction: jest.fn((cb: (client: typeof tx) => Promise<unknown>) =>
        cb(tx),
      ),
      payment: {
        findUnique: jest.fn(),
      },
    } as unknown as PrismaService;

    const ledgerService = new LedgerService();
    const postSpy = jest.spyOn(ledgerService, 'postJournalEntry');
    const service = new PaymentsService(prisma, ledgerService);

    return { service, tx, postSpy };
  }

  it('records a partial payment and transitions invoice to PARTIALLY_PAID', async () => {
    const createdPayment = {
      id: 'pay-1',
      tenantId,
      invoiceId,
      amount: new Prisma.Decimal('200.00'),
      method: PaymentMethod.BANK_TRANSFER,
      paidAt: new Date('2026-01-10T00:00:00.000Z'),
      invoice: { id: invoiceId },
    };

    const { service, tx, postSpy } = createService({
      invoice: {
        findFirst: jest.fn().mockResolvedValue({
          id: invoiceId,
          tenantId,
          amount: new Prisma.Decimal('500.00'),
          status: InvoiceStatus.PENDING,
          payments: [],
        }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      payment: {
        create: jest.fn().mockResolvedValue(createdPayment),
      },
    });

    const result = await service.create(tenantId, {
      invoiceId,
      amount: 200,
      method: PaymentMethod.BANK_TRANSFER,
      paidAt: '2026-01-10T00:00:00.000Z',
    });

    expect(result.amountPaid).toBe('200.00');
    expect(result.remainingBalance).toBe('300.00');
    expect(tx.invoice.updateMany).toHaveBeenCalledWith({
      where: {
        id: invoiceId,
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
        status: InvoiceStatus.PARTIALLY_PAID,
      },
    });
    expect(postSpy).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({
        referenceType: 'PAYMENT',
        referenceId: 'pay-1',
        lines: [
          { accountId: cashAccount.id, debit: new Prisma.Decimal(200) },
          { accountId: arAccount.id, credit: new Prisma.Decimal(200) },
        ],
      }),
    );
  });

  it('completes remaining balance and transitions invoice to PAID', async () => {
    const paidAt = new Date('2026-01-15T00:00:00.000Z');
    const createdPayment = {
      id: 'pay-2',
      tenantId,
      invoiceId,
      amount: new Prisma.Decimal('300.00'),
      method: PaymentMethod.BANK_TRANSFER,
      paidAt,
      invoice: { id: invoiceId },
    };

    const { service, tx } = createService({
      invoice: {
        findFirst: jest.fn().mockResolvedValue({
          id: invoiceId,
          tenantId,
          amount: new Prisma.Decimal('500.00'),
          status: InvoiceStatus.PARTIALLY_PAID,
          payments: [{ amount: new Prisma.Decimal('200.00') }],
        }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      payment: {
        create: jest.fn().mockResolvedValue(createdPayment),
      },
    });

    const result = await service.create(tenantId, {
      invoiceId,
      amount: 300,
      paidAt: paidAt.toISOString(),
    });

    expect(result.amountPaid).toBe('500.00');
    expect(result.remainingBalance).toBe('0.00');
    expect(tx.invoice.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          status: InvoiceStatus.PAID,
          paidAt,
        },
      }),
    );
  });

  it('replays an existing payment when Idempotency-Key was already used', async () => {
    const existingPayment = {
      id: 'pay-existing',
      tenantId,
      invoiceId,
      amount: new Prisma.Decimal('500.00'),
      method: PaymentMethod.BANK_TRANSFER,
      paidAt: new Date('2026-01-10T00:00:00.000Z'),
      idempotencyKey: 'key-123',
      invoice: {
        id: invoiceId,
        amount: new Prisma.Decimal('500.00'),
        payments: [{ amount: new Prisma.Decimal('500.00') }],
      },
    };

    const { service, tx, postSpy } = createService({
      payment: {
        findUnique: jest.fn().mockResolvedValue(existingPayment),
      },
    });

    const result = await service.create(
      tenantId,
      { invoiceId, amount: 500 },
      'key-123',
    );

    expect(result.id).toBe('pay-existing');
    expect(result.amountPaid).toBe('500.00');
    expect(result.remainingBalance).toBe('0.00');
    expect(tx.payment.create).not.toHaveBeenCalled();
    expect(postSpy).not.toHaveBeenCalled();
  });

  it('throws NotFoundException when invoice does not exist', async () => {
    const { service } = createService({
      invoice: { findFirst: jest.fn().mockResolvedValue(null) },
    });

    await expect(
      service.create(tenantId, { invoiceId, amount: 500 }),
    ).rejects.toThrow(NotFoundException);
  });

  it('rejects PAID and VOID invoices', async () => {
    const { service: paidService } = createService({
      invoice: {
        findFirst: jest.fn().mockResolvedValue({
          id: invoiceId,
          tenantId,
          amount: new Prisma.Decimal('500.00'),
          status: InvoiceStatus.PAID,
          payments: [],
        }),
      },
    });

    await expect(
      paidService.create(tenantId, { invoiceId, amount: 500 }),
    ).rejects.toThrow(BadRequestException);

    const { service: voidService } = createService({
      invoice: {
        findFirst: jest.fn().mockResolvedValue({
          id: invoiceId,
          tenantId,
          amount: new Prisma.Decimal('500.00'),
          status: InvoiceStatus.VOID,
          payments: [],
        }),
      },
    });

    await expect(
      voidService.create(tenantId, { invoiceId, amount: 500 }),
    ).rejects.toThrow(BadRequestException);
  });

  it('rejects overpayments exceeding remaining balance', async () => {
    const { service } = createService({
      invoice: {
        findFirst: jest.fn().mockResolvedValue({
          id: invoiceId,
          tenantId,
          amount: new Prisma.Decimal('500.00'),
          status: InvoiceStatus.PARTIALLY_PAID,
          payments: [{ amount: new Prisma.Decimal('200.00') }],
        }),
      },
    });

    await expect(
      service.create(tenantId, { invoiceId, amount: 300.01 }),
    ).rejects.toThrow(BadRequestException);
  });

  it('rejects concurrent duplicate payment when atomic claim returns count 0', async () => {
    const { service } = createService({
      invoice: {
        findFirst: jest.fn().mockResolvedValue({
          id: invoiceId,
          tenantId,
          amount: new Prisma.Decimal('500.00'),
          status: InvoiceStatus.PENDING,
          payments: [],
        }),
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
    });

    await expect(
      service.create(tenantId, { invoiceId, amount: 500 }),
    ).rejects.toThrow(BadRequestException);
  });
});
