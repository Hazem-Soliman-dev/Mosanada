import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { AccountType, NormalBalance } from '@prisma/client';
import { IsDateString } from 'class-validator';

export class IncomeStatementQueryDto {
  @ApiProperty({
    example: '2024-01-01',
    description: 'Start date (YYYY-MM-DD)',
  })
  @IsDateString()
  startDate: string;

  @ApiProperty({ example: '2024-12-31', description: 'End date (YYYY-MM-DD)' })
  @IsDateString()
  endDate: string;
}

export class BalanceSheetQueryDto {
  @ApiProperty({
    example: '2024-12-31',
    description: 'As of date (YYYY-MM-DD)',
  })
  @IsDateString()
  asOfDate: string;
}

export class IncomeStatementResponseDto {
  @ApiProperty({
    example: { subscriptionRevenue: 5000, total: 5000 },
    description: 'Revenue breakdown',
  })
  revenue: { subscriptionRevenue: number; total: number };

  @ApiPropertyOptional({
    example: { total: 0 },
    description: 'Expense totals (omitted when zero)',
  })
  expenses?: { total: number };

  @ApiProperty({
    example: 5000,
    description: 'Net income (revenue - expenses)',
  })
  netIncome: number;
}

export class BalanceSheetResponseDto {
  @ApiProperty({
    example: { cash: 5000, accountsReceivable: 0, total: 5000 },
    description: 'Asset accounts',
  })
  assets: { cash: number; accountsReceivable: number; total: number };

  @ApiProperty({
    example: { deferredRevenue: 0, total: 0 },
    description: 'Liability accounts',
  })
  liabilities: { deferredRevenue: number; total: number };

  @ApiProperty({
    example: { retainedEarnings: 5000, total: 5000 },
    description: 'Equity (explicit equity + retained earnings)',
  })
  equity: { retainedEarnings: number; total: number };

  @ApiProperty({
    example: true,
    description: 'True if Assets === Liabilities + Equity',
  })
  balanceCheck: boolean;
}

export class TrialBalanceAccountDto {
  @ApiProperty({ example: '550e8400-e29b-41d4-a716-446655440000' })
  accountId: string;

  @ApiProperty({ example: '1001' })
  code: string;

  @ApiProperty({ example: 'Cash' })
  name: string;

  @ApiProperty({ example: AccountType.ASSET, enum: AccountType })
  type: AccountType;

  @ApiProperty({ example: NormalBalance.DEBIT, enum: NormalBalance })
  normalBalance: NormalBalance;

  @ApiProperty({ example: 500 })
  totalDebit: number;

  @ApiProperty({ example: 0 })
  totalCredit: number;

  @ApiProperty({ example: 500 })
  balance: number;
}

export class TrialBalanceTotalsDto {
  @ApiProperty({ example: 1000 })
  totalDebit: number;

  @ApiProperty({ example: 1000 })
  totalCredit: number;

  @ApiProperty({ example: true })
  isBalanced: boolean;
}

export class TrialBalanceResponseDto {
  @ApiProperty({ example: '2026-12-31' })
  asOfDate: string;

  @ApiProperty({ type: [TrialBalanceAccountDto] })
  accounts: TrialBalanceAccountDto[];

  @ApiProperty({ type: TrialBalanceTotalsDto })
  totals: TrialBalanceTotalsDto;
}

export class ArAgingBucketsDto {
  @ApiProperty({ example: 500 })
  current: number;

  @ApiProperty({ example: 250 })
  days1To30: number;

  @ApiProperty({ example: 0 })
  days31To60: number;

  @ApiProperty({ example: 0 })
  days61Plus: number;

  @ApiProperty({ example: 750 })
  totalOutstanding: number;
}

export class SubscriptionStatusCountsDto {
  @ApiProperty({ example: 5 })
  active: number;

  @ApiProperty({ example: 1 })
  paused: number;

  @ApiProperty({ example: 1 })
  cancelled: number;

  @ApiProperty({ example: 0 })
  expired: number;
}

export class SaasMetricsResponseDto {
  @ApiProperty({ example: 1500 })
  mrr: number;

  @ApiProperty({ example: 18000 })
  arr: number;

  @ApiProperty({ type: SubscriptionStatusCountsDto })
  subscriptions: SubscriptionStatusCountsDto;

  @ApiProperty({ example: 14.29 })
  churnRatePercent: number;

  @ApiProperty({ type: ArAgingBucketsDto })
  arAging: ArAgingBucketsDto;
}
