import 'dotenv/config';
import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createApp } from './app.factory';

async function bootstrap() {
  const logger = new Logger('Bootstrap');
  const app = await createApp();
  const configService = app.get(ConfigService);
  const port = configService.get<number>('PORT', 3000);

  await app.listen(port);
  logger.log(`🚀 Mosanada SaaS is running on: http://localhost:${port}`);
  logger.log(`📚 Swagger UI: http://localhost:${port}/api/docs`);
  logger.log(`✨ Scalar Reference: http://localhost:${port}/api/reference`);
  logger.log(`📄 OpenAPI JSON: http://localhost:${port}/api/docs-json`);
}

void bootstrap();
