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
    } as unknown as PrismaService;

    const ledgerService = new LedgerService();
    const postSpy = jest.spyOn(ledgerService, 'postJournalEntry');
    const service = new PaymentsService(prisma, ledgerService);

    return { service, tx, postSpy };
  }

  it('records an exact payment atomically and posts DR Cash / CR AR', async () => {
    const createdPayment = {
      id: 'pay-1',
      tenantId,
      invoiceId,
      amount: new Prisma.Decimal('500.00'),
      method: PaymentMethod.BANK_TRANSFER,
      paidAt: new Date('2026-01-10T00:00:00.000Z'),
    };

    const { service, tx, postSpy } = createService({
      invoice: {
        findFirst: jest.fn().mockResolvedValue({
          id: invoiceId,
          tenantId,
          amount: new Prisma.Decimal('500.00'),
          status: InvoiceStatus.PENDING,
        }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      payment: {
        create: jest.fn().mockResolvedValue(createdPayment),
      },
    });

    const result = await service.create(tenantId, {
      invoiceId,
      amount: 500,
      method: PaymentMethod.BANK_TRANSFER,
      paidAt: '2026-01-10T00:00:00.000Z',
    });

    expect(result).toEqual(createdPayment);
    expect(tx.invoice.updateMany).toHaveBeenCalledWith({
      where: {
        id: invoiceId,
        tenantId,
        status: { in: [InvoiceStatus.PENDING, InvoiceStatus.OVERDUE] },
      },
      data: {
        status: InvoiceStatus.PAID,
        paidAt: new Date('2026-01-10T00:00:00.000Z'),
      },
    });
    expect(postSpy).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({
        tenantId,
        referenceType: 'PAYMENT',
        referenceId: 'pay-1',
        lines: [
          { accountId: cashAccount.id, debit: new Prisma.Decimal(500) },
          { accountId: arAccount.id, credit: new Prisma.Decimal(500) },
        ],
      }),
    );
  });

  it('throws NotFoundException when invoice does not exist', async () => {
    const { service } = createService({
      invoice: { findFirst: jest.fn().mockResolvedValue(null) },
    });

    await expect(
      service.create(tenantId, { invoiceId, amount: 500 }),
    ).rejects.toThrow(NotFoundException);
  });

  it('rejects PAID invoices', async () => {
    const { service } = createService({
      invoice: {
        findFirst: jest.fn().mockResolvedValue({
          id: invoiceId,
          tenantId,
          amount: new Prisma.Decimal('500.00'),
          status: InvoiceStatus.PAID,
        }),
      },
    });

    await expect(
      service.create(tenantId, { invoiceId, amount: 500 }),
    ).rejects.toThrow(BadRequestException);
  });

  it('rejects VOID invoices', async () => {
    const { service } = createService({
      invoice: {
        findFirst: jest.fn().mockResolvedValue({
          id: invoiceId,
          tenantId,
          amount: new Prisma.Decimal('500.00'),
          status: InvoiceStatus.VOID,
        }),
      },
    });

    await expect(
      service.create(tenantId, { invoiceId, amount: 500 }),
    ).rejects.toThrow(BadRequestException);
  });

  it('rejects partial or overpayment amounts', async () => {
    const { service } = createService({
      invoice: {
        findFirst: jest.fn().mockResolvedValue({
          id: invoiceId,
          tenantId,
          amount: new Prisma.Decimal('500.00'),
          status: InvoiceStatus.PENDING,
        }),
      },
    });

    await expect(
      service.create(tenantId, { invoiceId, amount: 100 }),
    ).rejects.toThrow(BadRequestException);

    await expect(
      service.create(tenantId, { invoiceId, amount: 600 }),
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
        }),
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
    });

    await expect(
      service.create(tenantId, { invoiceId, amount: 500 }),
    ).rejects.toThrow(BadRequestException);
  });
});
