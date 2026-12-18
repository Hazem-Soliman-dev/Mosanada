import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { ErrorResponseDto } from './common/dto/error-response.dto';
import { PaginationMetaDto } from './common/dto/pagination.dto';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';

export function configureApp(app: INestApplication): void {
  const configService = app.get(ConfigService);

  app.enableShutdownHooks();

  // Disable CSP so Swagger UI inline auto-auth script and Scalar CDN load cleanly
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
    .setTitle('Mosanada SaaS API')
    .setDescription(
      `Multi-tenant SaaS backend for subscription management with **double-entry bookkeeping** and **deferred revenue recognition**.\n\n` +
        `## Documentation Portals\n` +
        `- **Swagger UI:** [/api/docs](/api/docs) *(auto-authorizes JWT on register/login)*\n` +
        `- **Scalar Interactive Reference:** [/api/reference](/api/reference) *(modern dark/light UI + code snippets)*\n` +
        `- **OpenAPI 3.0 JSON:** [/api/docs-json](/api/docs-json)\n\n` +
        `## 60-Second End-to-End Demo Flow\n` +
        `1. **Register** a tenant via \`POST /api/auth/register\` (token is captured automatically in Swagger UI).\n` +
        `2. Create a **Plan** (\`POST /api/plans\`), a **Customer** (\`POST /api/customers\`), and a **Subscription** (\`POST /api/subscriptions\`).\n` +
        `3. **Generate Invoices** (\`POST /api/billing/generate-invoices\`) → DR Accounts Receivable, CR Deferred Revenue.\n` +
        `4. **Record Partial & Final Payments** (\`POST /api/payments\` with optional \`Idempotency-Key\`) → DR Cash, CR Accounts Receivable.\n` +
        `5. **Recognize Revenue** (\`POST /api/accounting/recognize-revenue\` with a future \`asOfDate\` for instant demo) → DR Deferred Revenue, CR Subscription Revenue.\n` +
        `6. Inspect **Financial Reports**: Income Statement, Balance Sheet (\`balanceCheck: true\`), Trial Balance (\`isBalanced: true\`), and SaaS Metrics (MRR, ARR, churn, AR aging).\n\n` +
        `## Multi-Tenancy & RBAC\n` +
        `Every tenant is isolated by \`tenantId\` extracted from the JWT. Admin-only operations (team management, plan mutations, invoice generation/voiding, revenue recognition) require \`ADMIN\` role; \`MEMBER\` users have read and standard operational access.`,
    )
    .setVersion('2.0.0')
    .setLicense('MIT', 'https://opensource.org/licenses/MIT')
    .addBearerAuth()
    .addTag('Health', 'Service & database health status')
    .addTag('Auth', 'Register tenant, login & user profile')
    .addTag('Users', 'Manage tenant team members (Admin only)')
    .addTag('Plans', 'Manage subscription plans')
    .addTag('Customers', 'Manage customers')
    .addTag('Subscriptions', 'Manage subscription lifecycle')
    .addTag(
      'Billing',
      'Generate recurring invoices, mark overdue, and void invoices',
    )
    .addTag(
      'Payments',
      'Record full/partial payments with Idempotency-Key support',
    )
    .addTag(
      'Accounting',
      'Chart of accounts, ledger, journal entries, revenue recognition',
    )
    .addTag(
      'Reports',
      'Income statement, balance sheet, trial balance & SaaS metrics',
    )
    .build();

  const document = SwaggerModule.createDocument(app, config, {
    extraModels: [ErrorResponseDto, PaginationMetaDto],
  });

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
    jsonDocumentUrl: 'api/docs-json',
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

  const scalarHtml = `<!doctype html>
<html>
  <head>
    <title>Mosanada SaaS — API Reference</title>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
  </head>
  <body>
    <script
      id="api-reference"
      data-url="/api/docs-json"
      data-configuration='{"theme":"kepler","metaData":{"title":"Mosanada SaaS — API Reference"},"authentication":{"preferredSecurityScheme":"bearer"}}'
    ></script>
    <script src="https://cdn.jsdelivr.net/npm/@scalar/api-reference"></script>
  </body>
</html>`;

  const httpAdapter = app.getHttpAdapter();
  httpAdapter.get('/api/reference', (_req: Request, res: Response) => {
    res.type('text/html').send(scalarHtml);
  });

  httpAdapter.get('/', (_req: Request, res: Response) => {
    res.redirect('/api/docs');
  });
}

export async function createApp(): Promise<INestApplication> {
  const app = await NestFactory.create(AppModule);
  configureApp(app);
  return app;
}
