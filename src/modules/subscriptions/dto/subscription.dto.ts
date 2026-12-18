import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { SubscriptionStatus } from '@prisma/client';
import {
  IsDateString,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
} from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination.dto';
import { CustomerResponseDto } from '../../customers/dto/customer.dto';
import { PlanResponseDto } from '../../plans/dto/plan.dto';

export class CreateSubscriptionDto {
  @ApiProperty({
    example: '550e8400-e29b-41d4-a716-446655440000',
    description: 'Customer ID',
  })
  @IsString()
  @IsNotEmpty()
  customerId: string;

  @ApiProperty({
    example: '550e8400-e29b-41d4-a716-446655440001',
    description: 'Plan ID',
  })
  @IsString()
  @IsNotEmpty()
  planId: string;

  @ApiPropertyOptional({
    example: '2024-01-01',
    description: 'Start date (defaults to today)',
  })
  @IsOptional()
  @IsDateString()
  startDate?: string;
}

export class ChangeSubscriptionPlanDto {
  @ApiProperty({
    example: '550e8400-e29b-41d4-a716-446655440002',
    description: 'New active Plan ID',
  })
  @IsUUID()
  planId: string;
}

export class ListSubscriptionsQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({
    example: SubscriptionStatus.ACTIVE,
    enum: SubscriptionStatus,
  })
  @IsOptional()
  @IsEnum(SubscriptionStatus)
  status?: SubscriptionStatus;

  @ApiPropertyOptional({
    example: '550e8400-e29b-41d4-a716-446655440000',
  })
  @IsOptional()
  @IsUUID()
  customerId?: string;
}

export class SubscriptionResponseDto {
  @ApiProperty({ example: '550e8400-e29b-41d4-a716-446655440000' })
  id: string;

  @ApiProperty({ example: SubscriptionStatus.ACTIVE, enum: SubscriptionStatus })
  status: SubscriptionStatus;

  @ApiProperty({ example: '2024-01-01T00:00:00.000Z' })
  startDate: Date;

  @ApiProperty({ example: '2024-01-01T00:00:00.000Z' })
  currentPeriodStart: Date;

  @ApiProperty({ example: '2024-01-31T23:59:59.999Z' })
  currentPeriodEnd: Date;

  @ApiPropertyOptional({ nullable: true })
  cancelledAt?: Date | null;

  @ApiPropertyOptional({ type: () => CustomerResponseDto })
  customer?: CustomerResponseDto;

  @ApiPropertyOptional({ type: () => PlanResponseDto })
  plan?: PlanResponseDto;
}
