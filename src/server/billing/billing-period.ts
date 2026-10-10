/**
 * Deterministic billing period utility for Muejam Studio.
 * Normalizes all billing periods to calendar month start dates: 'YYYY-MM-01'.
 */

export function isValidBillingPeriod(period: string): boolean {
  if (!period || typeof period !== 'string') return false;
  return /^\d{4}-(0[1-9]|1[0-2])-01$/.test(period);
}

export function getBillingPeriod(date: Date = new Date()): string {
  const yyyy = date.getUTCFullYear();
  const mm = String(date.getUTCMonth() + 1).padStart(2, '0');
  return `${yyyy}-${mm}-01`;
}

export function getNextBillingPeriod(currentPeriod: string | Date = new Date()): string {
  let date: Date;
  if (typeof currentPeriod === 'string') {
    if (!isValidBillingPeriod(currentPeriod)) {
      throw new Error(`Invalid billing period format: ${currentPeriod}. Expected YYYY-MM-01.`);
    }
    const [yyyy, mm] = currentPeriod.split('-').map(Number);
    date = new Date(Date.UTC(yyyy, mm - 1, 1));
  } else {
    date = new Date(Date.UTC(currentPeriod.getUTCFullYear(), currentPeriod.getUTCMonth(), 1));
  }

  // Advance by 1 month
  const nextMonth = date.getUTCMonth() + 1;
  const nextDate = new Date(Date.UTC(date.getUTCFullYear(), nextMonth, 1));
  return getBillingPeriod(nextDate);
}

export function getPreviousBillingPeriod(currentPeriod: string | Date = new Date()): string {
  let date: Date;
  if (typeof currentPeriod === 'string') {
    if (!isValidBillingPeriod(currentPeriod)) {
      throw new Error(`Invalid billing period format: ${currentPeriod}. Expected YYYY-MM-01.`);
    }
    const [yyyy, mm] = currentPeriod.split('-').map(Number);
    date = new Date(Date.UTC(yyyy, mm - 1, 1));
  } else {
    date = new Date(Date.UTC(currentPeriod.getUTCFullYear(), currentPeriod.getUTCMonth(), 1));
  }

  const prevMonth = date.getUTCMonth() - 1;
  const prevDate = new Date(Date.UTC(date.getUTCFullYear(), prevMonth, 1));
  return getBillingPeriod(prevDate);
}
