import { LOGIN_BUDGET } from '../config/limits.js';

/**
 * Per-address login budget (spec 2026-12-04): one fixed window per key,
 * starting at its first admitted attempt. In memory, no timers; the table is
 * bounded by dropping the oldest key.
 */
export type BudgetCheck =
  { ok: true } | { ok: false; retryAfterSeconds: number; firstRefusal: boolean };

const MS_PER_SECOND = 1000;

interface Entry {
  windowStart: number;
  count: number;
  refusalReported: boolean;
}

const entries = new Map<string, Entry>();

function isExpired(entry: Entry, now: number): boolean {
  // now < windowStart: the wall clock stepped back, so the window restarts.
  return now - entry.windowStart >= LOGIN_BUDGET.windowMs || now < entry.windowStart;
}

function liveEntry(key: string, now: number): Entry | undefined {
  const entry = entries.get(key);
  if (entry === undefined) return undefined;
  if (isExpired(entry, now)) {
    entries.delete(key);
    return undefined;
  }
  return entry;
}

function check(key: string, now: number = Date.now()): BudgetCheck {
  const entry = liveEntry(key, now);
  if (entry === undefined || entry.count < LOGIN_BUDGET.attempts) return { ok: true };
  const firstRefusal = !entry.refusalReported;
  entry.refusalReported = true;
  const retryAfterSeconds = Math.max(
    1,
    Math.ceil((entry.windowStart + LOGIN_BUDGET.windowMs - now) / MS_PER_SECOND),
  );
  return { ok: false, retryAfterSeconds, firstRefusal };
}

function charge(key: string, now: number = Date.now()): void {
  const entry = liveEntry(key, now);
  if (entry !== undefined) {
    entry.count += 1;
    return;
  }
  if (entries.size >= LOGIN_BUDGET.maxAddresses) {
    const oldest = entries.keys().next();
    if (oldest.done !== true) entries.delete(oldest.value);
  }
  entries.set(key, { windowStart: now, count: 1, refusalReported: false });
}

export const loginBudget = {
  check,
  charge,
  clear: (key: string): void => {
    entries.delete(key);
  },
  reset: (): void => {
    entries.clear();
  },
  size: (): number => entries.size,
};
