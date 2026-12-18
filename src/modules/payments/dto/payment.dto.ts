import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { PaymentMethod } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  IsDateString,
  IsEnum,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Min,
} from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination.dto';

export class CreatePaymentDto {
  @ApiProperty({
    example: '550e8400-e29b-41d4-a716-446655440000',
    description: 'Invoice ID',
  })
  @IsString()
  @IsNotEmpty()
  invoiceId: string;

  @ApiProperty({ example: 500.0, description: 'Payment amount', type: Number })
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  @Type(() => Number)
  amount: number;

  @ApiPropertyOptional({
    example: PaymentMethod.BANK_TRANSFER,
    enum: PaymentMethod,
    default: PaymentMethod.BANK_TRANSFER,
  })
  @IsOptional()
  @IsEnum(PaymentMethod)
  method?: PaymentMethod;

  @ApiPropertyOptional({
    example: '2024-01-10T00:00:00.000Z',
    description: 'Payment date (defaults to now)',
  })
  @IsOptional()
  @IsDateString()
  paidAt?: string;
}

export class ListPaymentsQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({
    example: '550e8400-e29b-41d4-a716-446655440000',
    description: 'Filter by invoice ID',
  })
  @IsOptional()
  @IsUUID()
  invoiceId?: string;

  @ApiPropertyOptional({
    example: PaymentMethod.BANK_TRANSFER,
    enum: PaymentMethod,
  })
  @IsOptional()
  @IsEnum(PaymentMethod)
  method?: PaymentMethod;
}

export class PaymentResponseDto {
  @ApiProperty({ example: '550e8400-e29b-41d4-a716-446655440000' })
  id: string;

  @ApiProperty({ example: '500.00' })
  amount: any;

  @ApiProperty({ example: PaymentMethod.BANK_TRANSFER, enum: PaymentMethod })
  method: PaymentMethod;

  @ApiProperty({ example: '2024-01-10T00:00:00.000Z' })
  paidAt: Date;

  @ApiPropertyOptional({ example: '500.00' })
  amountPaid?: string;

  @ApiPropertyOptional({ example: '0.00' })
  remainingBalance?: string;

  @ApiProperty()
  invoice?: any;
}
