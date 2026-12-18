import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
} from '@nestjs/common';
import { Account, Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { DEFAULT_CHART_OF_ACCOUNTS } from './constants/accounts.constants';

export type DbClient = PrismaService | Prisma.TransactionClient;

export interface PostJournalEntryLineInput {
  accountId: string;
  debit?: Prisma.Decimal | number | string;
  credit?: Prisma.Decimal | number | string;
}

export interface PostJournalEntryInput {
  tenantId: string;
  date: Date;
  description: string;
  referenceType: string;
  referenceId: string;
  lines: PostJournalEntryLineInput[];
}

@Injectable()
export class LedgerService {
  async seedDefaultAccounts(tx: DbClient, tenantId: string): Promise<void> {
    await tx.account.createMany({
      data: DEFAULT_CHART_OF_ACCOUNTS.map((account) => ({
        tenantId,
        code: account.code,
        name: account.name,
        type: account.type,
        normalBalance: account.normalBalance,
      })),
    });
  }

  async getAccountsByCodes<T extends string>(
    tx: DbClient,
    tenantId: string,
    codes: readonly T[],
  ): Promise<Record<T, Account>> {
    const accounts = await tx.account.findMany({
      where: {
        tenantId,
        code: { in: [...codes] },
      },
    });

    const byCode = new Map(accounts.map((account) => [account.code, account]));
    const result = {} as Record<T, Account>;

    for (const code of codes) {
      const account = byCode.get(code);
      if (!account) {
        throw new InternalServerErrorException(
          'Chart of accounts not properly seeded for this tenant',
        );
      }
      result[code] = account;
    }

    return result;
  }

  async postJournalEntry(tx: DbClient, input: PostJournalEntryInput) {
    if (input.lines.length < 2) {
      throw new BadRequestException(
        'A journal entry must have at least two lines',
      );
    }

    let totalDebit = new Prisma.Decimal(0);
    let totalCredit = new Prisma.Decimal(0);

    const normalizedLines = input.lines.map((line) => {
      const debit = new Prisma.Decimal(line.debit ?? 0);
      const credit = new Prisma.Decimal(line.credit ?? 0);

      if (debit.lt(0) || credit.lt(0)) {
        throw new BadRequestException(
          'Journal entry line amounts cannot be negative',
        );
      }
      if (debit.eq(0) && credit.eq(0)) {
        throw new BadRequestException(
          'Journal entry line must have a non-zero debit or credit',
        );
      }
      if (debit.gt(0) && credit.gt(0)) {
        throw new BadRequestException(
          'Journal entry line cannot have both debit and credit',
        );
      }

      totalDebit = totalDebit.plus(debit);
      totalCredit = totalCredit.plus(credit);

      return {
        accountId: line.accountId,
        debit,
        credit,
      };
    });

    if (!totalDebit.gt(0) || !totalDebit.equals(totalCredit)) {
      throw new InternalServerErrorException(
        `Double-entry invariant violated: debits (${totalDebit.toFixed(2)}) != credits (${totalCredit.toFixed(2)})`,
      );
    }

    return tx.journalEntry.create({
      data: {
        tenantId: input.tenantId,
        date: input.date,
        description: input.description,
        referenceType: input.referenceType,
        referenceId: input.referenceId,
        lines: {
          create: normalizedLines,
        },
      },
      include: {
        lines: true,
      },
    });
  }
}
