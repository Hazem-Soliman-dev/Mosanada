import {
  Body,
  Controller,
  Get,
  Headers,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiHeader,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { TenantId } from '../../common/decorators/tenant.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import {
  CreatePaymentDto,
  ListPaymentsQueryDto,
  PaymentResponseDto,
} from './dto/payment.dto';
import { PaymentsService } from './payments.service';

@ApiTags('Payments')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('api/payments')
export class PaymentsController {
  constructor(private paymentsService: PaymentsService) {}

  @Post()
  @ApiOperation({
    summary: 'Record a payment',
    description:
      'Records a full or partial payment against an invoice. Creates journal entry: DR Cash, CR Accounts Receivable. Updates invoice status to PARTIALLY_PAID or PAID. Supports Idempotency-Key header.',
  })
  @ApiHeader({
    name: 'Idempotency-Key',
    required: false,
    description:
      'Optional unique key to safely retry payment requests without duplicate charges',
  })
  @ApiResponse({
    status: 201,
    description: 'Payment recorded',
    type: PaymentResponseDto,
  })
  @ApiResponse({ status: 404, description: 'Invoice not found' })
  @ApiResponse({
    status: 400,
    description:
      'Invoice already paid, voided, or payment exceeds remaining balance',
  })
  async create(
    @TenantId() tenantId: string,
    @Body() dto: CreatePaymentDto,
    @Headers('idempotency-key') idempotencyKey?: string,
  ) {
    return this.paymentsService.create(tenantId, dto, idempotencyKey);
  }

  @Get()
  @ApiOperation({ summary: 'List all payments' })
  @ApiResponse({
    status: 200,
    description: 'Paginated list of payments',
    type: [PaymentResponseDto],
  })
  async findAll(
    @TenantId() tenantId: string,
    @Query() query: ListPaymentsQueryDto,
  ) {
    return this.paymentsService.findAll(tenantId, query);
  }
}
