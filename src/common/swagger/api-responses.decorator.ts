import { applyDecorators, Type } from '@nestjs/common';
import {
  ApiExtraModels,
  ApiOkResponse,
  ApiResponse,
  getSchemaPath,
} from '@nestjs/swagger';
import { ErrorResponseDto } from '../dto/error-response.dto';
import { PaginationMetaDto } from '../dto/pagination.dto';

export function ApiPaginatedResponse<TModel extends Type<unknown>>(
  model: TModel,
  description = 'Paginated list',
) {
  return applyDecorators(
    ApiExtraModels(PaginationMetaDto, model),
    ApiOkResponse({
      description,
      schema: {
        type: 'object',
        properties: {
          data: {
            type: 'array',
            items: { $ref: getSchemaPath(model) },
          },
          meta: { $ref: getSchemaPath(PaginationMetaDto) },
        },
        required: ['data', 'meta'],
      },
    }),
  );
}

export interface ApiStandardErrorsOptions {
  auth?: boolean;
  admin?: boolean;
  notFound?: boolean;
  conflict?: boolean;
  badRequest?: boolean;
  rateLimited?: boolean;
}

export function ApiStandardErrors(options: ApiStandardErrorsOptions = {}) {
  const {
    auth = true,
    admin = false,
    notFound = false,
    conflict = false,
    badRequest = true,
    rateLimited = false,
  } = options;

  const decorators: Array<MethodDecorator & ClassDecorator> = [];

  if (badRequest) {
    decorators.push(
      ApiResponse({
        status: 400,
        description: 'Bad Request',
        type: ErrorResponseDto,
      }),
    );
  }
  if (auth) {
    decorators.push(
      ApiResponse({
        status: 401,
        description: 'Unauthorized',
        type: ErrorResponseDto,
      }),
    );
  }
  if (admin) {
    decorators.push(
      ApiResponse({
        status: 403,
        description: 'Forbidden — Admin role required',
        type: ErrorResponseDto,
      }),
    );
  }
  if (notFound) {
    decorators.push(
      ApiResponse({
        status: 404,
        description: 'Not Found',
        type: ErrorResponseDto,
      }),
    );
  }
  if (conflict) {
    decorators.push(
      ApiResponse({
        status: 409,
        description: 'Conflict',
        type: ErrorResponseDto,
      }),
    );
  }
  if (rateLimited) {
    decorators.push(
      ApiResponse({
        status: 429,
        description: 'Too Many Requests',
        type: ErrorResponseDto,
      }),
    );
  }

  return applyDecorators(...decorators);
}
