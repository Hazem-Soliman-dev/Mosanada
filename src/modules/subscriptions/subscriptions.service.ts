import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, SubscriptionStatus } from '@prisma/client';
import { buildPaginatedResponse } from '../../common/dto/pagination.dto';
import { calculatePeriodEnd } from '../../common/utils/billing-period.util';
import { PrismaService } from '../../prisma/prisma.service';
import {
  CreateSubscriptionDto,
  ListSubscriptionsQueryDto,
} from './dto/subscription.dto';

@Injectable()
export class SubscriptionsService {
  constructor(private prisma: PrismaService) {}

  async create(tenantId: string, dto: CreateSubscriptionDto) {
    const customer = await this.prisma.customer.findFirst({
      where: { id: dto.customerId, tenantId },
    });
    if (!customer) throw new NotFoundException('Customer not found');

    const plan = await this.prisma.plan.findFirst({
      where: { id: dto.planId, tenantId, isActive: true },
    });
    if (!plan) throw new NotFoundException('Plan not found or inactive');

    const startDate = dto.startDate ? new Date(dto.startDate) : new Date();
    const periodStart = new Date(startDate);
    const periodEnd = calculatePeriodEnd(periodStart, plan.billingCycle);

    return this.prisma.subscription.create({
      data: {
        tenantId,
        customerId: dto.customerId,
        planId: dto.planId,
        status: SubscriptionStatus.ACTIVE,
        startDate,
        currentPeriodStart: periodStart,
        currentPeriodEnd: periodEnd,
      },
      include: { customer: true, plan: true },
    });
  }

  async findAll(tenantId: string, query: ListSubscriptionsQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;

    const where: Prisma.SubscriptionWhereInput = {
      tenantId,
      ...(query.status ? { status: query.status } : {}),
      ...(query.customerId ? { customerId: query.customerId } : {}),
    };

    const [subscriptions, total] = await Promise.all([
      this.prisma.subscription.findMany({
        where,
        include: { customer: true, plan: true },
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
      this.prisma.subscription.count({ where }),
    ]);

    return buildPaginatedResponse(subscriptions, total, page, limit);
  }

  async findOne(tenantId: string, id: string) {
    const sub = await this.prisma.subscription.findFirst({
      where: { id, tenantId },
      include: { customer: true, plan: true, invoices: true },
    });
    if (!sub) throw new NotFoundException('Subscription not found');
    return sub;
  }

  async cancel(tenantId: string, id: string) {
    const sub = await this.prisma.subscription.findFirst({
      where: { id, tenantId },
    });
    if (!sub) throw new NotFoundException('Subscription not found');
    if (sub.status === SubscriptionStatus.CANCELLED) {
      throw new BadRequestException('Subscription is already cancelled');
    }

    return this.prisma.subscription.update({
      where: { id },
      data: {
        status: SubscriptionStatus.CANCELLED,
        cancelledAt: new Date(),
      },
      include: { customer: true, plan: true },
    });
  }

  async pause(tenantId: string, id: string) {
    const sub = await this.prisma.subscription.findFirst({
      where: { id, tenantId },
    });
    if (!sub) throw new NotFoundException('Subscription not found');
    if (sub.status !== SubscriptionStatus.ACTIVE) {
      throw new BadRequestException('Only active subscriptions can be paused');
    }

    return this.prisma.subscription.update({
      where: { id },
      data: { status: SubscriptionStatus.PAUSED },
      include: { customer: true, plan: true },
    });
  }

  async resume(tenantId: string, id: string) {
    const sub = await this.prisma.subscription.findFirst({
      where: { id, tenantId },
    });
    if (!sub) throw new NotFoundException('Subscription not found');
    if (sub.status !== SubscriptionStatus.PAUSED) {
      throw new BadRequestException('Only paused subscriptions can be resumed');
    }

    return this.prisma.subscription.update({
      where: { id },
      data: { status: SubscriptionStatus.ACTIVE },
      include: { customer: true, plan: true },
    });
  }

  async changePlan(tenantId: string, id: string, planId: string) {
    const sub = await this.prisma.subscription.findFirst({
      where: { id, tenantId },
    });
    if (!sub) throw new NotFoundException('Subscription not found');
    if (
      sub.status !== SubscriptionStatus.ACTIVE &&
      sub.status !== SubscriptionStatus.PAUSED
    ) {
      throw new BadRequestException(
        'Cannot change plan for a cancelled or expired subscription',
      );
    }
    if (sub.planId === planId) {
      throw new BadRequestException('Subscription is already on this plan');
    }

    const plan = await this.prisma.plan.findFirst({
      where: { id: planId, tenantId, isActive: true },
    });
    if (!plan) throw new NotFoundException('Plan not found or inactive');

    return this.prisma.subscription.update({
      where: { id },
      data: { planId: plan.id },
      include: { customer: true, plan: true },
    });
  }
}
