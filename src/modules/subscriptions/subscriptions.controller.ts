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
import { TenantId } from '../../common/decorators/tenant.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import {
  ApiPaginatedResponse,
  ApiStandardErrors,
} from '../../common/swagger/api-responses.decorator';
import {
  ChangeSubscriptionPlanDto,
  CreateSubscriptionDto,
  ListSubscriptionsQueryDto,
  SubscriptionResponseDto,
} from './dto/subscription.dto';
import { SubscriptionsService } from './subscriptions.service';

@ApiTags('Subscriptions')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('api/subscriptions')
export class SubscriptionsController {
  constructor(private subscriptionsService: SubscriptionsService) {}

  @Post()
  @ApiOperation({
    summary: 'Create a subscription',
    description: 'Link a customer to a plan',
  })
  @ApiResponse({
    status: 201,
    description: 'Subscription created',
    type: SubscriptionResponseDto,
  })
  @ApiStandardErrors({ notFound: true })
  async create(
    @TenantId() tenantId: string,
    @Body() dto: CreateSubscriptionDto,
  ) {
    return this.subscriptionsService.create(tenantId, dto);
  }

  @Get()
  @ApiOperation({ summary: 'List all subscriptions' })
  @ApiPaginatedResponse(
    SubscriptionResponseDto,
    'Paginated list of subscriptions',
  )
  @ApiStandardErrors()
  async findAll(
    @TenantId() tenantId: string,
    @Query() query: ListSubscriptionsQueryDto,
  ) {
    return this.subscriptionsService.findAll(tenantId, query);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get subscription details' })
  @ApiParam({ name: 'id', description: 'Subscription ID' })
  @ApiResponse({
    status: 200,
    description: 'Subscription details',
    type: SubscriptionResponseDto,
  })
  @ApiStandardErrors({ notFound: true })
  async findOne(
    @TenantId() tenantId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.subscriptionsService.findOne(tenantId, id);
  }

  @Patch(':id/pause')
  @ApiOperation({ summary: 'Pause an active subscription' })
  @ApiParam({ name: 'id', description: 'Subscription ID' })
  @ApiResponse({
    status: 200,
    description: 'Subscription paused',
    type: SubscriptionResponseDto,
  })
  @ApiStandardErrors({ notFound: true })
  async pause(
    @TenantId() tenantId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.subscriptionsService.pause(tenantId, id);
  }

  @Patch(':id/resume')
  @ApiOperation({ summary: 'Resume a paused subscription' })
  @ApiParam({ name: 'id', description: 'Subscription ID' })
  @ApiResponse({
    status: 200,
    description: 'Subscription resumed',
    type: SubscriptionResponseDto,
  })
  @ApiStandardErrors({ notFound: true })
  async resume(
    @TenantId() tenantId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.subscriptionsService.resume(tenantId, id);
  }

  @Patch(':id/change-plan')
  @ApiOperation({ summary: 'Change subscription plan (upgrade/downgrade)' })
  @ApiParam({ name: 'id', description: 'Subscription ID' })
  @ApiResponse({
    status: 200,
    description: 'Subscription plan changed',
    type: SubscriptionResponseDto,
  })
  @ApiStandardErrors({ notFound: true })
  async changePlan(
    @TenantId() tenantId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ChangeSubscriptionPlanDto,
  ) {
    return this.subscriptionsService.changePlan(tenantId, id, dto.planId);
  }

  @Patch(':id/cancel')
  @ApiOperation({ summary: 'Cancel a subscription' })
  @ApiParam({ name: 'id', description: 'Subscription ID' })
  @ApiResponse({
    status: 200,
    description: 'Subscription cancelled',
    type: SubscriptionResponseDto,
  })
  @ApiStandardErrors({ notFound: true })
  async cancel(
    @TenantId() tenantId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.subscriptionsService.cancel(tenantId, id);
  }
}
