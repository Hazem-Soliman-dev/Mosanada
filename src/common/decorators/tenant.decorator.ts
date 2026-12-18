import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { JwtPayload } from './current-user.decorator';

export const TenantId = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): string => {
    const request = ctx.switchToHttp().getRequest<{ user?: JwtPayload }>();
    return request.user?.tenantId ?? '';
  },
);
