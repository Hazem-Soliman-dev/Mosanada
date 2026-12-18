import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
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
