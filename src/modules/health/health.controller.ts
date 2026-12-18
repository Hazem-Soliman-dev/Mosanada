import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import {
  ApiOperation,
  ApiProperty,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { PrismaService } from '../../prisma/prisma.service';

export class HealthResponseDto {
  @ApiProperty({ example: 'ok' })
  status: 'ok' | 'error';

  @ApiProperty({ example: 'up' })
  database: 'up' | 'down';

  @ApiProperty({ example: '2026-01-01T00:00:00.000Z' })
  timestamp: string;

  @ApiProperty({ example: 42 })
  uptimeSeconds: number;
}

@ApiTags('Health')
@SkipThrottle()
@Controller('api/health')
export class HealthController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  @ApiOperation({
    summary: 'Health check',
    description:
      'Verifies service availability and PostgreSQL database connectivity.',
  })
  @ApiResponse({
    status: 200,
    description: 'Service is healthy',
    type: HealthResponseDto,
  })
  @ApiResponse({ status: 503, description: 'Database unavailable' })
  async check(): Promise<HealthResponseDto> {
    const timestamp = new Date().toISOString();
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      return {
        status: 'ok',
        database: 'up',
        timestamp,
        uptimeSeconds: Math.floor(process.uptime()),
      };
    } catch {
      throw new ServiceUnavailableException({
        status: 'error',
        database: 'down',
        timestamp,
      });
    }
  }
}
