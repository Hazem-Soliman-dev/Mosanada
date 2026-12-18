import { AccountType, NormalBalance } from '@prisma/client';

export const ACCOUNT_CODES = {
  CASH: '1001',
  ACCOUNTS_RECEIVABLE: '1002',
  DEFERRED_REVENUE: '2001',
  SUBSCRIPTION_REVENUE: '4001',
} as const;

export const JOURNAL_REFERENCE_TYPES = {
  INVOICE: 'INVOICE',
  INVOICE_VOID: 'INVOICE_VOID',
  PAYMENT: 'PAYMENT',
  REVENUE_RECOGNITION: 'REVENUE_RECOGNITION',
} as const;

export const DEFAULT_CHART_OF_ACCOUNTS: ReadonlyArray<{
  code: string;
  name: string;
  type: AccountType;
  normalBalance: NormalBalance;
}> = [
  {
    code: ACCOUNT_CODES.CASH,
    name: 'Cash',
    type: AccountType.ASSET,
    normalBalance: NormalBalance.DEBIT,
  },
  {
    code: ACCOUNT_CODES.ACCOUNTS_RECEIVABLE,
    name: 'Accounts Receivable',
    type: AccountType.ASSET,
    normalBalance: NormalBalance.DEBIT,
  },
  {
    code: ACCOUNT_CODES.DEFERRED_REVENUE,
    name: 'Deferred Revenue',
    type: AccountType.LIABILITY,
    normalBalance: NormalBalance.CREDIT,
  },
  {
    code: ACCOUNT_CODES.SUBSCRIPTION_REVENUE,
    name: 'Subscription Revenue',
    type: AccountType.REVENUE,
    normalBalance: NormalBalance.CREDIT,
  },
];
