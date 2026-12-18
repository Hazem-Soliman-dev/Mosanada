import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiBearerAuth,
} from '@nestjs/swagger';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { TenantId } from '../../common/decorators/tenant.decorator';
import { ReportsService } from './reports.service';
import {
  BalanceSheetQueryDto,
  BalanceSheetResponseDto,
  IncomeStatementQueryDto,
  IncomeStatementResponseDto,
} from './dto/reports.dto';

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
  async balanceSheet(
    @TenantId() tenantId: string,
    @Query() query: BalanceSheetQueryDto,
  ) {
    return this.reportsService.getBalanceSheet(tenantId, query.asOfDate);
  }
}
