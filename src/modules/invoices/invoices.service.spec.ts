import { BadRequestException, NotFoundException } from '@nestjs/common';
import {
  AccountType,
  BillingCycle,
  InvoiceStatus,
  NormalBalance,
  Prisma,
  SubscriptionStatus,
} from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import {
  ACCOUNT_CODES,
  JOURNAL_REFERENCE_TYPES,
} from '../accounting/constants/accounts.constants';
import { LedgerService } from '../accounting/ledger.service';
import { InvoicesService } from './invoices.service';

describe('InvoicesService', () => {
  const tenantId = 'tenant-1';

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

  const deferredAccount = {
    id: 'acc-def',
    tenantId,
    code: ACCOUNT_CODES.DEFERRED_REVENUE,
    name: 'Deferred Revenue',
    type: AccountType.LIABILITY,
    normalBalance: NormalBalance.CREDIT,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  describe('voidInvoice', () => {
    function createVoidContext(overrides: {
      invoice?: unknown;
      recognition?: unknown;
      updateCount?: number;
    }) {
      const voidedInvoice = { id: 'inv-1', status: InvoiceStatus.VOID };
      const tx = {
        invoice: {
          findFirst: jest.fn().mockResolvedValue(overrides.invoice ?? null),
          updateMany: jest
            .fn()
            .mockResolvedValue({ count: overrides.updateCount ?? 1 }),
          findUnique: jest.fn().mockResolvedValue(voidedInvoice),
        },
        journalEntry: {
          findUnique: jest
            .fn()
            .mockResolvedValue(overrides.recognition ?? null),
          create: jest.fn().mockResolvedValue({ id: 'je-void', lines: [] }),
        },
        account: {
          findMany: jest.fn().mockResolvedValue([arAccount, deferredAccount]),
        },
      };

      const prisma = {
        $transaction: jest.fn((cb: (client: typeof tx) => Promise<unknown>) =>
          cb(tx),
        ),
      } as unknown as PrismaService;
      const ledgerService = new LedgerService();
      const postSpy = jest.spyOn(ledgerService, 'postJournalEntry');
      const service = new InvoicesService(prisma, ledgerService);

      return { service, tx, postSpy };
    }

    it('voids an unpaid invoice and posts reversing DR Deferred Revenue / CR AR entry', async () => {
      const { service, tx, postSpy } = createVoidContext({
        invoice: {
          id: 'inv-1',
          tenantId,
          amount: new Prisma.Decimal('500.00'),
          status: InvoiceStatus.PENDING,
          payments: [],
        },
      });

      const result = await service.voidInvoice(tenantId, 'inv-1');

      expect(result?.status).toBe(InvoiceStatus.VOID);
      expect(tx.invoice.updateMany).toHaveBeenCalledWith({
        where: {
          id: 'inv-1',
          tenantId,
          status: { in: [InvoiceStatus.PENDING, InvoiceStatus.OVERDUE] },
        },
        data: { status: InvoiceStatus.VOID },
      });
      expect(postSpy).toHaveBeenCalledWith(
        tx,
        expect.objectContaining({
          referenceType: JOURNAL_REFERENCE_TYPES.INVOICE_VOID,
          referenceId: 'inv-1',
          lines: [
            {
              accountId: deferredAccount.id,
              debit: new Prisma.Decimal('500.00'),
            },
            { accountId: arAccount.id, credit: new Prisma.Decimal('500.00') },
          ],
        }),
      );
    });

    it('throws NotFoundException if invoice does not exist', async () => {
      const { service } = createVoidContext({ invoice: null });
      await expect(service.voidInvoice(tenantId, 'inv-1')).rejects.toThrow(
        NotFoundException,
      );
    });

    it('rejects voiding an invoice with payments or recognized revenue', async () => {
      const { service: paidService } = createVoidContext({
        invoice: {
          id: 'inv-1',
          tenantId,
          amount: new Prisma.Decimal('500.00'),
          status: InvoiceStatus.PARTIALLY_PAID,
          payments: [{ id: 'pay-1' }],
        },
      });
      await expect(paidService.voidInvoice(tenantId, 'inv-1')).rejects.toThrow(
        BadRequestException,
      );

      const { service: recognizedService } = createVoidContext({
        invoice: {
          id: 'inv-1',
          tenantId,
          amount: new Prisma.Decimal('500.00'),
          status: InvoiceStatus.PENDING,
          payments: [],
        },
        recognition: { id: 'je-rev' },
      });
      await expect(
        recognizedService.voidInvoice(tenantId, 'inv-1'),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('markOverdueInvoices', () => {
    it('updates PENDING and PARTIALLY_PAID invoices past dueDate', async () => {
      const updateMany = jest.fn().mockResolvedValue({ count: 3 });
      const prisma = {
        invoice: { updateMany },
      } as unknown as PrismaService;
      const service = new InvoicesService(prisma, new LedgerService());

      const res = await service.markOverdueInvoices(
        tenantId,
        '2026-02-20T00:00:00.000Z',
      );

      expect(res.markedOverdue).toBe(3);
      expect(updateMany).toHaveBeenCalledWith({
        where: {
          tenantId,
          status: {
            in: [InvoiceStatus.PENDING, InvoiceStatus.PARTIALLY_PAID],
          },
          dueDate: { lt: new Date('2026-02-20T00:00:00.000Z') },
        },
        data: { status: InvoiceStatus.OVERDUE },
      });
    });
  });

  describe('generateInvoices period rollover', () => {
    it('rolls an expired, already-billed subscription into the next billing cycle', async () => {
      const janStart = new Date('2026-01-01T00:00:00.000Z');
      const janEnd = new Date('2026-01-31T23:59:59.999Z');
      const febStart = new Date('2026-02-01T00:00:00.000Z');
      const febEnd = new Date('2026-02-28T23:59:59.999Z');

      const tx = {
        subscription: { update: jest.fn().mockResolvedValue({}) },
        invoice: {
          create: jest.fn().mockResolvedValue({
            id: 'inv-feb',
            periodStart: febStart,
            periodEnd: febEnd,
          }),
        },
        journalEntry: {
          create: jest.fn().mockResolvedValue({ id: 'je-feb', lines: [] }),
        },
      };

      const prisma = {
        subscription: {
          findMany: jest.fn().mockResolvedValue([
            {
              id: 'sub-1',
              tenantId,
              customerId: 'cust-1',
              status: SubscriptionStatus.ACTIVE,
              currentPeriodStart: janStart,
              currentPeriodEnd: janEnd,
              plan: {
                price: new Prisma.Decimal('500.00'),
                billingCycle: BillingCycle.MONTHLY,
              },
            },
          ]),
        },
        account: {
          findMany: jest.fn().mockResolvedValue([arAccount, deferredAccount]),
        },
        invoice: {
          findMany: jest.fn().mockResolvedValue([
            {
              subscriptionId: 'sub-1',
              periodStart: janStart,
              periodEnd: janEnd,
            },
          ]),
        },
        $transaction: jest.fn((cb: (client: typeof tx) => Promise<unknown>) =>
          cb(tx),
        ),
      } as unknown as PrismaService;

      const service = new InvoicesService(prisma, new LedgerService());
      const res = await service.generateInvoices(
        tenantId,
        '2026-02-05T00:00:00.000Z',
      );

      expect(res.generated).toBe(1);
      expect(res.skipped).toBe(0);
      expect(tx.subscription.update).toHaveBeenCalledWith({
        where: { id: 'sub-1' },
        data: {
          currentPeriodStart: febStart,
          currentPeriodEnd: febEnd,
        },
      });
      const createArgs = (
        tx.invoice.create.mock.calls as Array<
          [{ data: { periodStart: Date; periodEnd: Date } }]
        >
      )[0][0];
      expect(createArgs.data.periodStart).toEqual(febStart);
      expect(createArgs.data.periodEnd).toEqual(febEnd);
    });
  });
});
