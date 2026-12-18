import { BillingCycle } from '@prisma/client';

export function addMonthsSafely(date: Date, months: number): Date {
  const year = date.getUTCFullYear();
  const targetMonthIndex = date.getUTCMonth() + months;
  const lastDayOfTargetMonth = new Date(
    Date.UTC(year, targetMonthIndex + 1, 0),
  ).getUTCDate();
  const clampedDay = Math.min(date.getUTCDate(), lastDayOfTargetMonth);

  return new Date(
    Date.UTC(
      year,
      targetMonthIndex,
      clampedDay,
      date.getUTCHours(),
      date.getUTCMinutes(),
      date.getUTCSeconds(),
      date.getUTCMilliseconds(),
    ),
  );
}

export function calculatePeriodEnd(
  periodStart: Date,
  billingCycle: BillingCycle,
): Date {
  const monthsToAdd =
    billingCycle === BillingCycle.QUARTERLY
      ? 3
      : billingCycle === BillingCycle.YEARLY
        ? 12
        : 1;

  const nextPeriodStart = addMonthsSafely(periodStart, monthsToAdd);
  return new Date(nextPeriodStart.getTime() - 1);
}

export function advancePeriod(
  currentPeriodEnd: Date,
  billingCycle: BillingCycle,
): { periodStart: Date; periodEnd: Date } {
  const periodStart = new Date(currentPeriodEnd.getTime() + 1);
  const periodEnd = calculatePeriodEnd(periodStart, billingCycle);
  return { periodStart, periodEnd };
}
