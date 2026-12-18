import { BadRequestException, NotFoundException } from '@nestjs/common';
import {
  AccountType,
  InvoiceStatus,
  NormalBalance,
  Prisma,
} from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AccountingService } from './accounting.service';
import {
  ACCOUNT_CODES,
  JOURNAL_REFERENCE_TYPES,
} from './constants/accounts.constants';
import { LedgerService } from './ledger.service';

describe('AccountingService', () => {
  const tenantId = 'tenant-1';

  describe('getLedger', () => {
    it('throws NotFoundException when account does not exist', async () => {
      const prisma = {
        account: { findFirst: jest.fn().mockResolvedValue(null) },
      } as unknown as PrismaService;
      const service = new AccountingService(prisma, new LedgerService());

      await expect(service.getLedger(tenantId, 'missing-acc')).rejects.toThrow(
        NotFoundException,
      );
    });

    it('computes Prisma.Decimal running balance for DEBIT-normal and CREDIT-normal accounts', async () => {
      const cashAccount = {
        id: 'acc-cash',
        tenantId,
        code: ACCOUNT_CODES.CASH,
        name: 'Cash',
        type: AccountType.ASSET,
        normalBalance: NormalBalance.DEBIT,
      };
      const prismaDebit = {
        account: { findFirst: jest.fn().mockResolvedValue(cashAccount) },
        journalEntryLine: {
          findMany: jest.fn().mockResolvedValue([
            {
              debit: new Prisma.Decimal('0.30'),
              credit: new Prisma.Decimal('0.00'),
              journalEntry: {
                date: new Date('2026-01-01'),
                description: 'Inflow',
              },
            },
            {
              debit: new Prisma.Decimal('0.00'),
              credit: new Prisma.Decimal('0.10'),
              journalEntry: {
                date: new Date('2026-01-02'),
                description: 'Outflow',
              },
            },
          ]),
        },
      } as unknown as PrismaService;

      const debitService = new AccountingService(
        prismaDebit,
        new LedgerService(),
      );
      const cashLedger = await debitService.getLedger(tenantId, 'acc-cash');
      expect(cashLedger.balance).toBe('0.20');
      expect(cashLedger.ledger.map((l) => l.runningBalance)).toEqual([
        '0.30',
        '0.20',
      ]);

      const deferredAccount = {
        id: 'acc-def',
        tenantId,
        code: ACCOUNT_CODES.DEFERRED_REVENUE,
        name: 'Deferred Revenue',
        type: AccountType.LIABILITY,
        normalBalance: NormalBalance.CREDIT,
      };
      const prismaCredit = {
        account: { findFirst: jest.fn().mockResolvedValue(deferredAccount) },
        journalEntryLine: {
          findMany: jest.fn().mockResolvedValue([
            {
              debit: new Prisma.Decimal('0.00'),
              credit: new Prisma.Decimal('500.00'),
              journalEntry: {
                date: new Date('2026-01-01'),
                description: 'Invoice',
              },
            },
            {
              debit: new Prisma.Decimal('200.00'),
              credit: new Prisma.Decimal('0.00'),
              journalEntry: {
                date: new Date('2026-01-31'),
                description: 'Recognize',
              },
            },
          ]),
        },
      } as unknown as PrismaService;

      const creditService = new AccountingService(
        prismaCredit,
        new LedgerService(),
      );
      const defLedger = await creditService.getLedger(tenantId, 'acc-def');
      expect(defLedger.balance).toBe('300.00');
      expect(defLedger.ledger.map((l) => l.runningBalance)).toEqual([
        '500.00',
        '300.00',
      ]);
    });
  });

  describe('recognizeRevenue', () => {
    const deferredAccount = {
      id: 'acc-def',
      tenantId,
      code: ACCOUNT_CODES.DEFERRED_REVENUE,
      name: 'Deferred Revenue',
      type: AccountType.LIABILITY,
      normalBalance: NormalBalance.CREDIT,
    };
    const revenueAccount = {
      id: 'acc-rev',
      tenantId,
      code: ACCOUNT_CODES.SUBSCRIPTION_REVENUE,
      name: 'Subscription Revenue',
      type: AccountType.REVENUE,
      normalBalance: NormalBalance.CREDIT,
    };

    it('recognizes ended periods up to asOfDate, skips already recognized, and handles P2002 idempotently', async () => {
      const tx = {
        journalEntry: {
          create: jest.fn().mockResolvedValue({ id: 'je-1', lines: [] }),
        },
      };

      const invoiceFindMany = jest.fn().mockResolvedValue([
        {
          id: 'inv-1',
          amount: new Prisma.Decimal('500.00'),
          status: InvoiceStatus.PAID,
        },
        {
          id: 'inv-2',
          amount: new Prisma.Decimal('250.00'),
          status: InvoiceStatus.PENDING,
        },
        {
          id: 'inv-3',
          amount: new Prisma.Decimal('100.00'),
          status: InvoiceStatus.PENDING,
        },
      ]);

      let txCall = 0;
      const prisma = {
        account: {
          findMany: jest
            .fn()
            .mockResolvedValue([deferredAccount, revenueAccount]),
        },
        invoice: { findMany: invoiceFindMany },
        journalEntry: {
          findMany: jest.fn().mockResolvedValue([{ referenceId: 'inv-1' }]),
        },
        $transaction: jest.fn((cb: (client: typeof tx) => Promise<unknown>) => {
          txCall++;
          if (txCall === 2) {
            return Promise.reject(
              new Prisma.PrismaClientKnownRequestError('Duplicate', {
                code: 'P2002',
                clientVersion: '6.19.2',
              }),
            );
          }
          return cb(tx);
        }),
      } as unknown as PrismaService;

      const ledgerService = new LedgerService();
      const postSpy = jest.spyOn(ledgerService, 'postJournalEntry');
      const service = new AccountingService(prisma, ledgerService);

      const asOfDate = '2026-02-05T00:00:00.000Z';
      const result = await service.recognizeRevenue(tenantId, asOfDate);

      expect(invoiceFindMany).toHaveBeenCalledWith({
        where: {
          tenantId,
          periodEnd: { lte: new Date(asOfDate) },
          status: { not: InvoiceStatus.VOID },
        },
      });
      expect(result).toEqual({
        recognized: 1,
        skipped: 2,
        totalAmount: '250.00',
      });
      expect(postSpy).toHaveBeenCalledWith(
        tx,
        expect.objectContaining({
          referenceType: JOURNAL_REFERENCE_TYPES.REVENUE_RECOGNITION,
          referenceId: 'inv-2',
          date: new Date(asOfDate),
        }),
      );
    });
  });

  describe('getJournalEntries', () => {
    it('throws BadRequestException when from date is after to date', async () => {
      const prisma = {} as unknown as PrismaService;
      const service = new AccountingService(prisma, new LedgerService());

      await expect(
        service.getJournalEntries(tenantId, {
          page: 1,
          limit: 20,
          from: '2026-12-31',
          to: '2026-01-01',
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('returns paginated journal entries', async () => {
      const prisma = {
        journalEntry: {
          findMany: jest.fn().mockResolvedValue([{ id: 'je-1', lines: [] }]),
          count: jest.fn().mockResolvedValue(1),
        },
      } as unknown as PrismaService;
      const service = new AccountingService(prisma, new LedgerService());

      const res = await service.getJournalEntries(tenantId, {
        page: 1,
        limit: 10,
        referenceType: JOURNAL_REFERENCE_TYPES.INVOICE,
      });

      expect(res.data).toHaveLength(1);
      expect(res.meta).toEqual({
        total: 1,
        page: 1,
        limit: 10,
        totalPages: 1,
      });
    });
  });
});
