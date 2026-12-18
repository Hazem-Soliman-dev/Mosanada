import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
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
import {
  GenerateInvoicesDto,
  GenerateInvoicesResponseDto,
  InvoiceResponseDto,
  ListInvoicesQueryDto,
  MarkOverdueDto,
  MarkOverdueResponseDto,
} from './dto/invoice.dto';
import { InvoicesService } from './invoices.service';

@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('api')
export class InvoicesController {
  constructor(private invoicesService: InvoicesService) {}

  @Post('billing/generate-invoices')
  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN)
  @ApiTags('Billing')
  @ApiOperation({
    summary: 'Generate recurring invoices (Admin only)',
    description:
      'Generates invoices for all active subscriptions, automatically rolling over expired periods. IDEMPOTENT. Creates journal entries: DR Accounts Receivable, CR Deferred Revenue.',
  })
  @ApiResponse({
    status: 201,
    description: 'Invoices generated',
    type: GenerateInvoicesResponseDto,
  })
  @ApiStandardErrors({ admin: true })
  async generateInvoices(
    @TenantId() tenantId: string,
    @Body() dto: GenerateInvoicesDto = {},
  ) {
    return this.invoicesService.generateInvoices(tenantId, dto.asOfDate);
  }

  @Post('billing/mark-overdue')
  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN)
  @ApiTags('Billing')
  @ApiOperation({
    summary: 'Mark past-due invoices as overdue (Admin only)',
    description:
      'Transitions PENDING or PARTIALLY_PAID invoices with dueDate before asOfDate to OVERDUE.',
  })
  @ApiResponse({
    status: 201,
    description: 'Overdue check completed',
    type: MarkOverdueResponseDto,
  })
  @ApiStandardErrors({ admin: true })
  async markOverdue(
    @TenantId() tenantId: string,
    @Body() dto: MarkOverdueDto = {},
  ) {
    return this.invoicesService.markOverdueInvoices(tenantId, dto.asOfDate);
  }

  @Get('invoices')
  @ApiTags('Billing')
  @ApiOperation({ summary: 'List all invoices' })
  @ApiPaginatedResponse(InvoiceResponseDto, 'Paginated list of invoices')
  @ApiStandardErrors()
  async findAll(
    @TenantId() tenantId: string,
    @Query() query: ListInvoicesQueryDto,
  ) {
    return this.invoicesService.findAll(tenantId, query);
  }

  @Get('invoices/:id')
  @ApiTags('Billing')
  @ApiOperation({ summary: 'Get invoice details' })
  @ApiParam({ name: 'id', description: 'Invoice ID' })
  @ApiResponse({
    status: 200,
    description: 'Invoice details',
    type: InvoiceResponseDto,
  })
  @ApiStandardErrors({ notFound: true })
  async findOne(
    @TenantId() tenantId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.invoicesService.findOne(tenantId, id);
  }

  @Patch('invoices/:id/void')
  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN)
  @ApiTags('Billing')
  @ApiOperation({
    summary: 'Void an unpaid invoice (Admin only)',
    description:
      'Marks an unpaid invoice as VOID and posts an immutable reversing journal entry: DR Deferred Revenue, CR Accounts Receivable.',
  })
  @ApiParam({ name: 'id', description: 'Invoice ID' })
  @ApiResponse({
    status: 200,
    description: 'Invoice voided',
    type: InvoiceResponseDto,
  })
  @ApiStandardErrors({ admin: true, notFound: true })
  async voidInvoice(
    @TenantId() tenantId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.invoicesService.voidInvoice(tenantId, id);
  }
}
