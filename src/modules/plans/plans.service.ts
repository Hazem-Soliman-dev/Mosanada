import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { BillingCycle, Prisma } from '@prisma/client';
import { buildPaginatedResponse } from '../../common/dto/pagination.dto';
import { PrismaService } from '../../prisma/prisma.service';
import {
  CreatePlanDto,
  ListPlansQueryDto,
  UpdatePlanDto,
} from './dto/plan.dto';

@Injectable()
export class PlansService {
  constructor(private prisma: PrismaService) {}

  async create(tenantId: string, dto: CreatePlanDto) {
    return this.prisma.plan.create({
      data: {
        tenantId,
        name: dto.name,
        price: dto.price,
        billingCycle: dto.billingCycle ?? BillingCycle.MONTHLY,
        isActive: dto.isActive ?? true,
      },
    });
  }

  async findAll(tenantId: string, query: ListPlansQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;

    const where: Prisma.PlanWhereInput = {
      tenantId,
      ...(query.isActive !== undefined ? { isActive: query.isActive } : {}),
    };

    const [plans, total] = await Promise.all([
      this.prisma.plan.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
      this.prisma.plan.count({ where }),
    ]);

    return buildPaginatedResponse(plans, total, page, limit);
  }

  async findOne(tenantId: string, id: string) {
    const plan = await this.prisma.plan.findFirst({
      where: { id, tenantId },
    });
    if (!plan) throw new NotFoundException('Plan not found');
    return plan;
  }

  async update(tenantId: string, id: string, dto: UpdatePlanDto) {
    await this.findOne(tenantId, id);
    return this.prisma.plan.update({
      where: { id },
      data: {
        ...(dto.name && { name: dto.name }),
        ...(dto.price !== undefined && { price: dto.price }),
        ...(dto.billingCycle && { billingCycle: dto.billingCycle }),
        ...(dto.isActive !== undefined && { isActive: dto.isActive }),
      },
    });
  }

  async remove(tenantId: string, id: string) {
    await this.findOne(tenantId, id);
    const subscriptionCount = await this.prisma.subscription.count({
      where: { planId: id, tenantId },
    });
    if (subscriptionCount > 0) {
      throw new ConflictException(
        'Cannot delete a plan with existing subscriptions. Deactivate it instead.',
      );
    }
    return this.prisma.plan.delete({ where: { id } });
  }
}
