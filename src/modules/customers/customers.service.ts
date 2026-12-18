import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { buildPaginatedResponse } from '../../common/dto/pagination.dto';
import { PrismaService } from '../../prisma/prisma.service';
import {
  CreateCustomerDto,
  ListCustomersQueryDto,
  UpdateCustomerDto,
} from './dto/customer.dto';

@Injectable()
export class CustomersService {
  constructor(private prisma: PrismaService) {}

  async create(tenantId: string, dto: CreateCustomerDto) {
    const normalizedEmail = dto.email.trim().toLowerCase();
    const existing = await this.prisma.customer.findUnique({
      where: { tenantId_email: { tenantId, email: normalizedEmail } },
    });
    if (existing) {
      throw new ConflictException('Customer with this email already exists');
    }

    return this.prisma.customer.create({
      data: {
        tenantId,
        name: dto.name,
        email: normalizedEmail,
        phone: dto.phone,
      },
    });
  }

  async findAll(tenantId: string, query: ListCustomersQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;
    const search = query.search?.trim();

    const where: Prisma.CustomerWhereInput = {
      tenantId,
      ...(search
        ? {
            OR: [
              { name: { contains: search, mode: 'insensitive' } },
              { email: { contains: search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [customers, total] = await Promise.all([
      this.prisma.customer.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
      this.prisma.customer.count({ where }),
    ]);

    return buildPaginatedResponse(customers, total, page, limit);
  }

  async findOne(tenantId: string, id: string) {
    const customer = await this.prisma.customer.findFirst({
      where: { id, tenantId },
    });
    if (!customer) throw new NotFoundException('Customer not found');
    return customer;
  }

  async update(tenantId: string, id: string, dto: UpdateCustomerDto) {
    await this.findOne(tenantId, id);
    const normalizedEmail = dto.email
      ? dto.email.trim().toLowerCase()
      : undefined;

    if (normalizedEmail) {
      const existing = await this.prisma.customer.findFirst({
        where: { tenantId, email: normalizedEmail, NOT: { id } },
      });
      if (existing) {
        throw new ConflictException(
          'Another customer with this email already exists',
        );
      }
    }
    return this.prisma.customer.update({
      where: { id },
      data: {
        ...(dto.name && { name: dto.name }),
        ...(normalizedEmail && { email: normalizedEmail }),
        ...(dto.phone !== undefined && { phone: dto.phone }),
      },
    });
  }

  async remove(tenantId: string, id: string) {
    await this.findOne(tenantId, id);
    const [subscriptionCount, invoiceCount] = await Promise.all([
      this.prisma.subscription.count({ where: { customerId: id, tenantId } }),
      this.prisma.invoice.count({ where: { customerId: id, tenantId } }),
    ]);

    if (subscriptionCount > 0 || invoiceCount > 0) {
      throw new ConflictException(
        'Cannot delete a customer with existing subscriptions or invoices.',
      );
    }

    return this.prisma.customer.delete({ where: { id } });
  }
}
