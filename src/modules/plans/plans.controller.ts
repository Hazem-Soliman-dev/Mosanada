import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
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
  CreatePlanDto,
  ListPlansQueryDto,
  PlanResponseDto,
  UpdatePlanDto,
} from './dto/plan.dto';
import { PlansService } from './plans.service';

@ApiTags('Plans')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('api/plans')
export class PlansController {
  constructor(private plansService: PlansService) {}

  @Post()
  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN)
  @ApiOperation({ summary: 'Create a new plan (Admin only)' })
  @ApiResponse({
    status: 201,
    description: 'Plan created',
    type: PlanResponseDto,
  })
  @ApiStandardErrors({ admin: true })
  async create(@TenantId() tenantId: string, @Body() dto: CreatePlanDto) {
    return this.plansService.create(tenantId, dto);
  }

  @Get()
  @ApiOperation({ summary: 'List all plans' })
  @ApiPaginatedResponse(PlanResponseDto, 'Paginated list of plans')
  @ApiStandardErrors()
  async findAll(
    @TenantId() tenantId: string,
    @Query() query: ListPlansQueryDto,
  ) {
    return this.plansService.findAll(tenantId, query);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get a plan by ID' })
  @ApiParam({ name: 'id', description: 'Plan ID' })
  @ApiResponse({
    status: 200,
    description: 'Plan details',
    type: PlanResponseDto,
  })
  @ApiStandardErrors({ notFound: true })
  async findOne(
    @TenantId() tenantId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.plansService.findOne(tenantId, id);
  }

  @Put(':id')
  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN)
  @ApiOperation({ summary: 'Update a plan (Admin only)' })
  @ApiParam({ name: 'id', description: 'Plan ID' })
  @ApiResponse({
    status: 200,
    description: 'Plan updated',
    type: PlanResponseDto,
  })
  @ApiStandardErrors({ admin: true, notFound: true })
  async update(
    @TenantId() tenantId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdatePlanDto,
  ) {
    return this.plansService.update(tenantId, id, dto);
  }

  @Delete(':id')
  @UseGuards(RolesGuard)
  @Roles(Role.ADMIN)
  @ApiOperation({ summary: 'Delete a plan (Admin only)' })
  @ApiParam({ name: 'id', description: 'Plan ID' })
  @ApiResponse({ status: 200, description: 'Plan deleted' })
  @ApiStandardErrors({ admin: true, notFound: true, conflict: true })
  async remove(
    @TenantId() tenantId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.plansService.remove(tenantId, id);
  }
}
