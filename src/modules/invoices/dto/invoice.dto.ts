import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { InvoiceStatus, PaymentMethod } from '@prisma/client';
import { IsDateString, IsEnum, IsOptional, IsUUID } from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination.dto';
import { CustomerResponseDto } from '../../customers/dto/customer.dto';
import { SubscriptionResponseDto } from '../../subscriptions/dto/subscription.dto';

export class GenerateInvoicesDto {
  @ApiPropertyOptional({
    example: '2026-02-01T00:00:00.000Z',
    description:
      'Optional billing run timestamp. Advances expired subscription periods past this date (defaults to now).',
  })
  @IsOptional()
  @IsDateString()
  asOfDate?: string;
}

export class MarkOverdueDto {
  @ApiPropertyOptional({
    example: '2026-02-20T00:00:00.000Z',
    description: 'Cutoff timestamp for dueDate comparison (defaults to now).',
  })
  @IsOptional()
  @IsDateString()
  asOfDate?: string;
}

export class ListInvoicesQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({
    example: InvoiceStatus.PENDING,
    enum: InvoiceStatus,
  })
  @IsOptional()
  @IsEnum(InvoiceStatus)
  status?: InvoiceStatus;

  @ApiPropertyOptional({
    example: '550e8400-e29b-41d4-a716-446655440000',
  })
  @IsOptional()
  @IsUUID()
  customerId?: string;
}

export class InvoicePaymentSummaryDto {
  @ApiProperty({ example: '550e8400-e29b-41d4-a716-446655440000' })
  id: string;

  @ApiProperty({ example: '250.00', type: String })
  amount: string;

  @ApiProperty({ example: PaymentMethod.BANK_TRANSFER, enum: PaymentMethod })
  method: PaymentMethod;

  @ApiProperty({ example: '2024-01-10T00:00:00.000Z' })
  paidAt: Date;
}

export class InvoiceResponseDto {
  @ApiProperty({ example: '550e8400-e29b-41d4-a716-446655440000' })
  id: string;

  @ApiProperty({
    example: '500.00',
    type: String,
    description: 'Decimal invoice amount formatted as string',
  })
  amount: string;

  @ApiProperty({ example: InvoiceStatus.PENDING, enum: InvoiceStatus })
  status: InvoiceStatus;

  @ApiProperty({ example: '2024-01-01T00:00:00.000Z' })
  periodStart: Date;

  @ApiProperty({ example: '2024-01-31T23:59:59.999Z' })
  periodEnd: Date;

  @ApiProperty({ example: '2024-01-15T00:00:00.000Z' })
  dueDate: Date;

  @ApiPropertyOptional({ example: '2024-01-10T00:00:00.000Z', nullable: true })
  paidAt?: Date | null;

  @ApiPropertyOptional({ example: '250.00' })
  amountPaid?: string;

  @ApiPropertyOptional({ example: '250.00' })
  remainingBalance?: string;

  @ApiPropertyOptional({ type: () => SubscriptionResponseDto })
  subscription?: SubscriptionResponseDto;

  @ApiPropertyOptional({ type: () => CustomerResponseDto })
  customer?: CustomerResponseDto;

  @ApiPropertyOptional({ type: () => [InvoicePaymentSummaryDto] })
  payments?: InvoicePaymentSummaryDto[];
}

export class GenerateInvoicesResponseDto {
  @ApiProperty({
    example: 3,
    description: 'Number of new invoices generated',
  })
  generated: number;

  @ApiProperty({
    example: 2,
    description: 'Number of invoices skipped (already exist)',
  })
  skipped: number;

  @ApiProperty({ type: [InvoiceResponseDto] })
  invoices: InvoiceResponseDto[];
}

export class MarkOverdueResponseDto {
  @ApiProperty({ example: 2 })
  markedOverdue: number;

  @ApiProperty({ example: '2026-02-20T00:00:00.000Z' })
  asOfDate: string;
}
