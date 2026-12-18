import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { configureApp } from '../src/app.factory';
import { AppModule } from '../src/app.module';

const describeDb = process.env.RUN_DB_E2E === 'true' ? describe : describe.skip;

describeDb(
  'Full Multi-Tenant Billing & Accounting Flow (e2e with PostgreSQL)',
  () => {
    let app: INestApplication<App>;
    const runId = Date.now();

    let tenantAToken = '';
    let memberToken = '';
    let tenantBToken = '';
    let planId = '';
    let customerId = '';
    let subscriptionId = '';
    let firstInvoiceId = '';
    let secondInvoiceId = '';

    beforeAll(async () => {
      const moduleFixture: TestingModule = await Test.createTestingModule({
        imports: [AppModule],
      }).compile();

      app = moduleFixture.createNestApplication();
      configureApp(app);
      await app.init();
    });

    afterAll(async () => {
      if (app) {
        await app.close();
      }
    });

    it('executes end-to-end SaaS billing, partial payments, revenue recognition, voiding, and tenant isolation', async () => {
      const server = app.getHttpServer();

      // 1. Register Tenant A (Admin) & verify /api/auth/me + 4 seeded CoA accounts
      const regA = await request(server)
        .post('/api/auth/register')
        .send({
          companyName: `Acme E2E ${runId}`,
          email: `admin-a-${runId}@test.com`,
          password: 'StrongPassword123!',
        })
        .expect(201);
      tenantAToken = (regA.body as { access_token: string }).access_token;

      const meRes = await request(server)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${tenantAToken}`)
        .expect(200);
      expect((meRes.body as { role: string }).role).toBe('ADMIN');

      const coaRes = await request(server)
        .get('/api/accounts')
        .set('Authorization', `Bearer ${tenantAToken}`)
        .expect(200);
      expect(coaRes.body as unknown[]).toHaveLength(4);

      // 2. Invite MEMBER user and enforce RBAC (403 on Admin routes)
      const memberEmail = `member-a-${runId}@test.com`;
      await request(server)
        .post('/api/users')
        .set('Authorization', `Bearer ${tenantAToken}`)
        .send({
          email: memberEmail,
          password: 'StrongPassword123!',
          role: 'MEMBER',
        })
        .expect(201);

      const memberLogin = await request(server)
        .post('/api/auth/login')
        .send({
          email: memberEmail,
          password: 'StrongPassword123!',
        })
        .expect(200);
      memberToken = (memberLogin.body as { access_token: string }).access_token;

      await request(server)
        .post('/api/plans')
        .set('Authorization', `Bearer ${memberToken}`)
        .send({ name: 'Blocked Plan', price: 100, billingCycle: 'MONTHLY' })
        .expect(403);

      await request(server)
        .post('/api/billing/generate-invoices')
        .set('Authorization', `Bearer ${memberToken}`)
        .send({})
        .expect(403);

      // 3. Create Plan ($500/mo), Customer, and Subscription (startDate: 2026-01-01)
      const planRes = await request(server)
        .post('/api/plans')
        .set('Authorization', `Bearer ${tenantAToken}`)
        .send({ name: 'Pro Monthly', price: 500, billingCycle: 'MONTHLY' })
        .expect(201);
      planId = (planRes.body as { id: string }).id;

      const custRes = await request(server)
        .post('/api/customers')
        .set('Authorization', `Bearer ${tenantAToken}`)
        .send({ name: 'Jane Customer', email: `jane-${runId}@example.com` })
        .expect(201);
      customerId = (custRes.body as { id: string }).id;

      const subRes = await request(server)
        .post('/api/subscriptions')
        .set('Authorization', `Bearer ${tenantAToken}`)
        .send({
          customerId,
          planId,
          startDate: '2026-01-01T00:00:00.000Z',
        })
        .expect(201);
      subscriptionId = (subRes.body as { id: string }).id;
      expect(subscriptionId).toBeDefined();

      // 4. Generate invoices (idempotent)
      const gen1 = await request(server)
        .post('/api/billing/generate-invoices')
        .set('Authorization', `Bearer ${tenantAToken}`)
        .send({ asOfDate: '2026-01-05T00:00:00.000Z' })
        .expect(201);
      const gen1Body = gen1.body as {
        generated: number;
        skipped: number;
        invoices: Array<{ id: string }>;
      };
      expect(gen1Body.generated).toBe(1);
      firstInvoiceId = gen1Body.invoices[0].id;

      const gen2 = await request(server)
        .post('/api/billing/generate-invoices')
        .set('Authorization', `Bearer ${tenantAToken}`)
        .send({ asOfDate: '2026-01-05T00:00:00.000Z' })
        .expect(201);
      expect(
        (gen2.body as { generated: number; skipped: number }).generated,
      ).toBe(0);
      expect(
        (gen2.body as { generated: number; skipped: number }).skipped,
      ).toBe(1);

      // 5. Partial payment ($200) + Idempotency-Key replay + overpayment guard + final payment ($300)
      const idempKey = `e2e-pay-${runId}`;
      const pay1 = await request(server)
        .post('/api/payments')
        .set('Authorization', `Bearer ${tenantAToken}`)
        .set('Idempotency-Key', idempKey)
        .send({
          invoiceId: firstInvoiceId,
          amount: 200,
          method: 'BANK_TRANSFER',
          paidAt: '2026-01-10T00:00:00.000Z',
        })
        .expect(201);
      const pay1Body = pay1.body as {
        id: string;
        amountPaid: string;
        remainingBalance: string;
      };
      expect(pay1Body.amountPaid).toBe('200.00');
      expect(pay1Body.remainingBalance).toBe('300.00');

      const replayPay1 = await request(server)
        .post('/api/payments')
        .set('Authorization', `Bearer ${tenantAToken}`)
        .set('Idempotency-Key', idempKey)
        .send({
          invoiceId: firstInvoiceId,
          amount: 200,
          method: 'BANK_TRANSFER',
          paidAt: '2026-01-10T00:00:00.000Z',
        })
        .expect(201);
      expect((replayPay1.body as { id: string }).id).toBe(pay1Body.id);

      await request(server)
        .post('/api/payments')
        .set('Authorization', `Bearer ${tenantAToken}`)
        .send({ invoiceId: firstInvoiceId, amount: 400 })
        .expect(400);

      const pay2 = await request(server)
        .post('/api/payments')
        .set('Authorization', `Bearer ${tenantAToken}`)
        .send({
          invoiceId: firstInvoiceId,
          amount: 300,
          method: 'CREDIT_CARD',
          paidAt: '2026-01-15T00:00:00.000Z',
        })
        .expect(201);
      expect((pay2.body as { remainingBalance: string }).remainingBalance).toBe(
        '0.00',
      );

      // 6. Recognize revenue with asOfDate (idempotent)
      const rev1 = await request(server)
        .post('/api/accounting/recognize-revenue')
        .set('Authorization', `Bearer ${tenantAToken}`)
        .send({ asOfDate: '2026-02-05T00:00:00.000Z' })
        .expect(201);
      expect(rev1.body).toEqual({
        recognized: 1,
        skipped: 0,
        totalAmount: '500.00',
      });

      const rev2 = await request(server)
        .post('/api/accounting/recognize-revenue')
        .set('Authorization', `Bearer ${tenantAToken}`)
        .send({ asOfDate: '2026-02-05T00:00:00.000Z' })
        .expect(201);
      expect(rev2.body).toEqual({
        recognized: 0,
        skipped: 1,
        totalAmount: '0.00',
      });

      // 7. Verify Reports (Income Statement, Balance Sheet, Trial Balance, SaaS Metrics)
      const isRes = await request(server)
        .get(
          '/api/reports/income-statement?startDate=2026-01-01&endDate=2026-12-31',
        )
        .set('Authorization', `Bearer ${tenantAToken}`)
        .expect(200);
      expect((isRes.body as { netIncome: number }).netIncome).toBe(500);

      const bsRes = await request(server)
        .get('/api/reports/balance-sheet?asOfDate=2026-12-31')
        .set('Authorization', `Bearer ${tenantAToken}`)
        .expect(200);
      expect(bsRes.body).toEqual({
        assets: { cash: 500, accountsReceivable: 0, total: 500 },
        liabilities: { deferredRevenue: 0, total: 0 },
        equity: { retainedEarnings: 500, total: 500 },
        balanceCheck: true,
      });

      const tbRes = await request(server)
        .get('/api/reports/trial-balance?asOfDate=2026-12-31')
        .set('Authorization', `Bearer ${tenantAToken}`)
        .expect(200);
      expect(
        (tbRes.body as { totals: { isBalanced: boolean } }).totals.isBalanced,
      ).toBe(true);

      const metricsRes = await request(server)
        .get('/api/reports/saas-metrics')
        .set('Authorization', `Bearer ${tenantAToken}`)
        .expect(200);
      expect((metricsRes.body as { mrr: number; arr: number }).mrr).toBe(500);
      expect((metricsRes.body as { mrr: number; arr: number }).arr).toBe(6000);

      // 8. Period rollover + invoice voiding with reversing journal entry
      const rollover = await request(server)
        .post('/api/billing/generate-invoices')
        .set('Authorization', `Bearer ${tenantAToken}`)
        .send({ asOfDate: '2026-02-05T00:00:00.000Z' })
        .expect(201);
      const rolloverBody = rollover.body as {
        generated: number;
        invoices: Array<{ id: string }>;
      };
      expect(rolloverBody.generated).toBe(1);
      secondInvoiceId = rolloverBody.invoices[0].id;

      const voidRes = await request(server)
        .patch(`/api/invoices/${secondInvoiceId}/void`)
        .set('Authorization', `Bearer ${tenantAToken}`)
        .expect(200);
      expect((voidRes.body as { status: string }).status).toBe('VOID');

      const bsAfterVoid = await request(server)
        .get('/api/reports/balance-sheet?asOfDate=2026-12-31')
        .set('Authorization', `Bearer ${tenantAToken}`)
        .expect(200);
      expect((bsAfterVoid.body as { balanceCheck: boolean }).balanceCheck).toBe(
        true,
      );

      // 9. Register Tenant B and verify strict multi-tenant isolation
      const regB = await request(server)
        .post('/api/auth/register')
        .send({
          companyName: `Beta E2E ${runId}`,
          email: `admin-b-${runId}@test.com`,
          password: 'StrongPassword123!',
        })
        .expect(201);
      tenantBToken = (regB.body as { access_token: string }).access_token;

      const tenantBPlans = await request(server)
        .get('/api/plans')
        .set('Authorization', `Bearer ${tenantBToken}`)
        .expect(200);
      expect((tenantBPlans.body as { data: unknown[] }).data).toHaveLength(0);

      await request(server)
        .get(`/api/plans/${planId}`)
        .set('Authorization', `Bearer ${tenantBToken}`)
        .expect(404);

      await request(server)
        .get(`/api/customers/${customerId}`)
        .set('Authorization', `Bearer ${tenantBToken}`)
        .expect(404);

      await request(server)
        .get(`/api/invoices/${firstInvoiceId}`)
        .set('Authorization', `Bearer ${tenantBToken}`)
        .expect(404);
    });
  },
);
