import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { TenantId } from '../../common/decorators/tenant.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { ApiStandardErrors } from '../../common/swagger/api-responses.decorator';
import {
  BalanceSheetQueryDto,
  BalanceSheetResponseDto,
  IncomeStatementQueryDto,
  IncomeStatementResponseDto,
  SaasMetricsResponseDto,
  TrialBalanceResponseDto,
} from './dto/reports.dto';
import { ReportsService } from './reports.service';

@ApiTags('Reports')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('api/reports')
export class ReportsController {
  constructor(private reportsService: ReportsService) {}

  @Get('income-statement')
  @ApiOperation({
    summary: 'Income statement',
    description: 'Returns revenue and net income for the given date range.',
  })
  @ApiResponse({
    status: 200,
    description: 'Income statement',
    type: IncomeStatementResponseDto,
  })
  @ApiStandardErrors()
  async incomeStatement(
    @TenantId() tenantId: string,
    @Query() query: IncomeStatementQueryDto,
  ) {
    return this.reportsService.getIncomeStatement(
      tenantId,
      query.startDate,
      query.endDate,
    );
  }

  @Get('balance-sheet')
  @ApiOperation({
    summary: 'Balance sheet',
    description:
      'Returns assets, liabilities, equity, and a balance check as of the given date.',
  })
  @ApiResponse({
    status: 200,
    description: 'Balance sheet',
    type: BalanceSheetResponseDto,
  })
  @ApiStandardErrors()
  async balanceSheet(
    @TenantId() tenantId: string,
    @Query() query: BalanceSheetQueryDto,
  ) {
    return this.reportsService.getBalanceSheet(tenantId, query.asOfDate);
  }

  @Get('trial-balance')
  @ApiOperation({
    summary: 'Trial balance',
    description:
      'Lists cumulative debits, credits, and balances per account as of a date, verifying Total Debits === Total Credits.',
  })
  @ApiResponse({
    status: 200,
    description: 'Trial balance',
    type: TrialBalanceResponseDto,
  })
  @ApiStandardErrors()
  async trialBalance(
    @TenantId() tenantId: string,
    @Query() query: BalanceSheetQueryDto,
  ) {
    return this.reportsService.getTrialBalance(tenantId, query.asOfDate);
  }

  @Get('saas-metrics')
  @ApiOperation({
    summary: 'SaaS & AR aging metrics',
    description:
      'Returns MRR, ARR, subscription breakdown, churn rate, and Accounts Receivable aging buckets.',
  })
  @ApiResponse({
    status: 200,
    description: 'SaaS metrics',
    type: SaasMetricsResponseDto,
  })
  @ApiStandardErrors({ badRequest: false })
  async saasMetrics(@TenantId() tenantId: string) {
    return this.reportsService.getSaasMetrics(tenantId);
  }
}
