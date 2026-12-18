import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';

export function configureApp(app: INestApplication): void {
  const configService = app.get(ConfigService);

  app.enableShutdownHooks();

  // Disable CSP so Swagger UI inline auto-auth script and external favicon load cleanly
  app.use(helmet({ contentSecurityPolicy: false }));

  const corsOrigin = configService.get<string>('CORS_ORIGIN');
  const origin =
    corsOrigin && corsOrigin.trim() !== '*'
      ? corsOrigin
          .split(',')
          .map((o) => o.trim())
          .filter(Boolean)
      : true;
  app.enableCors({ origin });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: true },
    }),
  );

  app.useGlobalFilters(new AllExceptionsFilter());

  const config = new DocumentBuilder()
    .setTitle('Mosanada SaaS')
    .setDescription(
      `Multi-tenant SaaS backend for subscription management with double-entry bookkeeping and deferred revenue recognition.\n\n` +
        `## Quick Start\n` +
        `1. **Register** a tenant via POST /api/auth/register\n` +
        `2. 🔑 **Token is set automatically** — no copy-paste needed!\n` +
        `3. Create a **Plan**, then a **Customer**, then a **Subscription**\n` +
        `4. **Generate Invoices** → Record **Payment** → **Recognize Revenue**\n` +
        `5. Check **Reports** (Income Statement & Balance Sheet)\n`,
    )
    .setVersion('1.0.0')
    .setLicense('MIT', 'https://opensource.org/licenses/MIT')
    .addBearerAuth()
    .addTag('Health', 'Service & database health status')
    .addTag('Auth', 'Register tenant, login & user profile')
    .addTag('Users', 'Manage tenant team members (Admin only)')
    .addTag('Plans', 'Manage subscription plans')
    .addTag('Customers', 'Manage customers')
    .addTag('Subscriptions', 'Manage subscriptions')
    .addTag('Billing', 'Generate invoices')
    .addTag('Payments', 'Record payments')
    .addTag(
      'Accounting',
      'Chart of accounts, ledger, journal entries, revenue recognition',
    )
    .addTag('Reports', 'Financial reports')
    .build();

  const document = SwaggerModule.createDocument(app, config);

  // Custom JS that auto-captures JWT from register/login responses
  const autoAuthScript = `
    (function () {
      const originalFetch = window.fetch;
      window.fetch = async function (...args) {
        const response = await originalFetch.apply(this, args);
        const url = typeof args[0] === 'string' ? args[0] : args[0]?.url || '';
        if (url.includes('/api/auth/register') || url.includes('/api/auth/login')) {
          try {
            const cloned = response.clone();
            const data = await cloned.json();
            if (data.access_token) {
              window.ui.preauthorizeApiKey('bearer', data.access_token);
              const banner = document.createElement('div');
              banner.textContent = '🔑 Token set automatically! You are now authorized.';
              banner.style.cssText = 'position:fixed;top:0;left:0;right:0;padding:12px;background:#48bb78;color:#fff;text-align:center;font-weight:bold;z-index:9999;font-size:14px;';
              document.body.appendChild(banner);
              setTimeout(() => banner.remove(), 4000);
            }
          } catch (e) {}
        }
        return response;
      };
    })();
  `;

  SwaggerModule.setup('api/docs', app, document, {
    customSiteTitle: 'Mosanada SaaS — API Docs',
    customfavIcon: 'https://nestjs.com/img/logo-small.svg',
    customJsStr: [autoAuthScript],
    swaggerOptions: {
      persistAuthorization: true,
      docExpansion: 'list',
      filter: true,
      showRequestDuration: true,
    },
  });

  const httpAdapter = app.getHttpAdapter();
  httpAdapter.get('/', (_req: Request, res: Response) => {
    res.redirect('/api/docs');
  });
}

export async function createApp(): Promise<INestApplication> {
  const app = await NestFactory.create(AppModule);
  configureApp(app);
  return app;
}
