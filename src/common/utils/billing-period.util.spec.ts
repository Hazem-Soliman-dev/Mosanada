import { BillingCycle } from '@prisma/client';
import {
  addMonthsSafely,
  advancePeriod,
  calculatePeriodEnd,
} from './billing-period.util';

describe('billing-period.util', () => {
  it('clamps Jan 31 + 1 month to Feb 28 in non-leap years and Feb 29 in leap years', () => {
    const nonLeapJan31 = new Date('2025-01-31T00:00:00.000Z');
    const leapJan31 = new Date('2024-01-31T00:00:00.000Z');

    expect(addMonthsSafely(nonLeapJan31, 1).toISOString()).toBe(
      '2025-02-28T00:00:00.000Z',
    );
    expect(addMonthsSafely(leapJan31, 1).toISOString()).toBe(
      '2024-02-29T00:00:00.000Z',
    );
  });

  it('calculates periodEnd for MONTHLY, QUARTERLY, and YEARLY cycles', () => {
    const start = new Date('2026-01-01T00:00:00.000Z');

    expect(calculatePeriodEnd(start, BillingCycle.MONTHLY).toISOString()).toBe(
      '2026-01-31T23:59:59.999Z',
    );
    expect(
      calculatePeriodEnd(start, BillingCycle.QUARTERLY).toISOString(),
    ).toBe('2026-03-31T23:59:59.999Z');
    expect(calculatePeriodEnd(start, BillingCycle.YEARLY).toISOString()).toBe(
      '2026-12-31T23:59:59.999Z',
    );
  });

  it('advances an ended period cleanly to the next billing cycle', () => {
    const periodEnd = new Date('2026-01-31T23:59:59.999Z');
    const next = advancePeriod(periodEnd, BillingCycle.MONTHLY);

    expect(next.periodStart.toISOString()).toBe('2026-02-01T00:00:00.000Z');
    expect(next.periodEnd.toISOString()).toBe('2026-02-28T23:59:59.999Z');
  });
});
