import 'reflect-metadata';
import {
  ApiPaginatedResponse,
  ApiStandardErrors,
} from './api-responses.decorator';

class SampleItemDto {
  id: string;
}

class SampleController {
  @ApiPaginatedResponse(SampleItemDto, 'Sample paginated list')
  @ApiStandardErrors({ admin: true, notFound: true, conflict: true })
  list() {
    return [];
  }
}

describe('OpenAPI Swagger decorators', () => {
  it('attaches paginated 200 schema and standard error responses metadata', () => {
    const descriptor = Object.getOwnPropertyDescriptor(
      SampleController.prototype,
      'list',
    );
    expect(descriptor?.value).toBeDefined();

    const responses = Reflect.getMetadata(
      'swagger/apiResponse',
      descriptor!.value as object,
    ) as Record<string, { description?: string }>;

    expect(responses).toBeDefined();
    expect(responses['200']?.description).toBe('Sample paginated list');
    expect(responses['400']).toBeDefined();
    expect(responses['401']).toBeDefined();
    expect(responses['403']).toBeDefined();
    expect(responses['404']).toBeDefined();
    expect(responses['409']).toBeDefined();
  });
});
