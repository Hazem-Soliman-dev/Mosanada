import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { Roles } from '../../common/decorators/roles.decorator';
import { TenantId } from '../../common/decorators/tenant.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import {
  ApiPaginatedResponse,
  ApiStandardErrors,
} from '../../common/swagger/api-responses.decorator';
import { AccountingService } from './accounting.service';
import {
  AccountLedgerResponseDto,
  AccountResponseDto,
  JournalEntryResponseDto,
  ListJournalEntriesQueryDto,
  RecognizeRevenueDto,
  RevenueRecognitionResponseDto,
} from './dto/accounting.dto';

@ApiTags('Accounting')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('api')
export class AccountingController {
  constructor(private accountingService: AccountingService) {}

  @Get('accounts')
  @ApiOperation({ summary: 'Get chart of accounts' })
  @ApiResponse({
    status: 200,
    description: 'Chart of accounts',
    type: [AccountResponseDto],
  })
  @ApiStandardErrors({ badRequest: false })
  async getAccounts(@TenantId() tenantId: string) {
    return this.accountingService.getAccounts(tenantId);
  }

  @Get('accounts/:id/ledger')
  @ApiOperation({
    summary: 'Get ledger for an account',
    description:
      'Shows all journal entry lines for the given account with running balance.',
  })
  @ApiParam({ name: 'id', description: 'Account ID' })
  @ApiResponse({
    status: 200,
    description: 'Account ledger with running balance',
    type: AccountLedgerResponseDto,
  })
  @ApiStandardErrors({ notFound: true })
  async getLedger(
    @TenantId() tenantId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.accountingService.getLedger(tenantId, id);
  }

  @Get('journal-entries')
  @ApiOperation({ summary: 'List all journal entries' })
  @ApiPaginatedResponse(
    JournalEntryResponseDto,
    'Paginated list of journal entries',
  )
  @ApiStandardErrors()
  async getJournalEntries(
    @TenantId() tenantId: string,
    @Query() query: ListJournalEntriesQueryDto,
  ) {
    return this.accountingService.getJournalEntries(tenantId, query);
  }

  @Post('accounting/recognize-revenue')
  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN)
  @ApiOperation({
    summary: 'Recognize deferred revenue (Admin only)',
    description:
      'End-of-month revenue recognition. IDEMPOTENT. Creates journal entries: DR Deferred Revenue, CR Subscription Revenue — only for periods ending on or before asOfDate (defaults to now) that have not been recognized yet.',
  })
  @ApiResponse({
    status: 201,
    description: 'Revenue recognized',
    type: RevenueRecognitionResponseDto,
  })
  @ApiStandardErrors({ admin: true })
  async recognizeRevenue(
    @TenantId() tenantId: string,
    @Body() dto: RecognizeRevenueDto = {},
  ) {
    return this.accountingService.recognizeRevenue(tenantId, dto.asOfDate);
  }
}
