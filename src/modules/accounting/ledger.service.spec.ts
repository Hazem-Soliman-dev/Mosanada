import {
  BadRequestException,
  InternalServerErrorException,
} from '@nestjs/common';
import { Account, AccountType, NormalBalance, Prisma } from '@prisma/client';
import { ACCOUNT_CODES } from './constants/accounts.constants';
import { DbClient, LedgerService } from './ledger.service';

describe('LedgerService', () => {
  let service: LedgerService;

  beforeEach(() => {
    service = new LedgerService();
  });

  describe('postJournalEntry', () => {
    it('posts a balanced double-entry journal entry', async () => {
      const createMock = jest.fn().mockResolvedValue({
        id: 'je-1',
        lines: [],
      });
      const tx = {
        journalEntry: { create: createMock },
      } as unknown as DbClient;

      const date = new Date('2026-01-01T00:00:00.000Z');
      await service.postJournalEntry(tx, {
        tenantId: 'tenant-1',
        date,
        description: 'Invoice generated',
        referenceType: 'INVOICE',
        referenceId: 'inv-1',
        lines: [
          { accountId: 'acc-ar', debit: 500 },
          { accountId: 'acc-def', credit: 500 },
        ],
      });

      expect(createMock).toHaveBeenCalledTimes(1);
      expect(createMock).toHaveBeenCalledWith({
        data: {
          tenantId: 'tenant-1',
          date,
          description: 'Invoice generated',
          referenceType: 'INVOICE',
          referenceId: 'inv-1',
          lines: {
            create: [
              {
                accountId: 'acc-ar',
                debit: new Prisma.Decimal(500),
                credit: new Prisma.Decimal(0),
              },
              {
                accountId: 'acc-def',
                debit: new Prisma.Decimal(0),
                credit: new Prisma.Decimal(500),
              },
            ],
          },
        },
        include: { lines: true },
      });
    });

    it('throws InternalServerErrorException when debits do not equal credits', async () => {
      const tx = {
        journalEntry: { create: jest.fn() },
      } as unknown as DbClient;

      await expect(
        service.postJournalEntry(tx, {
          tenantId: 'tenant-1',
          date: new Date(),
          description: 'Unbalanced entry',
          referenceType: 'INVOICE',
          referenceId: 'inv-1',
          lines: [
            { accountId: 'acc-ar', debit: 500 },
            { accountId: 'acc-def', credit: 499.99 },
          ],
        }),
      ).rejects.toThrow(InternalServerErrorException);
    });

    it('throws BadRequestException when fewer than two lines are provided', async () => {
      const tx = {
        journalEntry: { create: jest.fn() },
      } as unknown as DbClient;

      await expect(
        service.postJournalEntry(tx, {
          tenantId: 'tenant-1',
          date: new Date(),
          description: 'Single line',
          referenceType: 'INVOICE',
          referenceId: 'inv-1',
          lines: [{ accountId: 'acc-ar', debit: 100 }],
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('throws BadRequestException for negative, zero-only, or dual-sided lines', async () => {
      const tx = {
        journalEntry: { create: jest.fn() },
      } as unknown as DbClient;

      await expect(
        service.postJournalEntry(tx, {
          tenantId: 'tenant-1',
          date: new Date(),
          description: 'Negative line',
          referenceType: 'INVOICE',
          referenceId: 'inv-1',
          lines: [
            { accountId: 'acc-ar', debit: -10 },
            { accountId: 'acc-def', credit: -10 },
          ],
        }),
      ).rejects.toThrow(BadRequestException);

      await expect(
        service.postJournalEntry(tx, {
          tenantId: 'tenant-1',
          date: new Date(),
          description: 'Zero line',
          referenceType: 'INVOICE',
          referenceId: 'inv-1',
          lines: [
            { accountId: 'acc-ar', debit: 0, credit: 0 },
            { accountId: 'acc-def', credit: 100 },
          ],
        }),
      ).rejects.toThrow(BadRequestException);

      await expect(
        service.postJournalEntry(tx, {
          tenantId: 'tenant-1',
          date: new Date(),
          description: 'Both sides',
          referenceType: 'INVOICE',
          referenceId: 'inv-1',
          lines: [
            { accountId: 'acc-ar', debit: 100, credit: 50 },
            { accountId: 'acc-def', credit: 50 },
          ],
        }),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('getAccountsByCodes', () => {
    it('throws InternalServerErrorException when a required account code is missing', async () => {
      const cashAccount: Account = {
        id: 'acc-cash',
        tenantId: 'tenant-1',
        code: ACCOUNT_CODES.CASH,
        name: 'Cash',
        type: AccountType.ASSET,
        normalBalance: NormalBalance.DEBIT,
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      const tx = {
        account: {
          findMany: jest.fn().mockResolvedValue([cashAccount]),
        },
      } as unknown as DbClient;

      await expect(
        service.getAccountsByCodes(tx, 'tenant-1', [
          ACCOUNT_CODES.CASH,
          ACCOUNT_CODES.ACCOUNTS_RECEIVABLE,
        ]),
      ).rejects.toThrow(InternalServerErrorException);
    });
  });
});
