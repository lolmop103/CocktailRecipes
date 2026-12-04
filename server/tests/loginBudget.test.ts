import { describe, expect, it } from 'vitest';
import { loginBudget } from '../src/lib/loginBudget.js';

const SECOND = 1000;
const MINUTE = 60_000;

function chargeTimes(key: string, times: number[]): void {
  for (const t of times) loginBudget.charge(key, t);
}

describe('loginBudget', () => {
  it('check_unknownAddress_ok', () => {
    expect(loginBudget.check('a', 0)).toEqual({ ok: true });
  });

  it('charge5_refusedUntilWindowEnd', () => {
    chargeTimes('a', [0, SECOND, 2 * SECOND, 3 * SECOND, 4 * SECOND]);
    expect(loginBudget.check('a', 10 * SECOND)).toEqual({
      ok: false,
      retryAfterSeconds: 890,
      firstRefusal: true,
    });
    expect(loginBudget.check('a', 11 * SECOND)).toEqual({
      ok: false,
      retryAfterSeconds: 889,
      firstRefusal: false,
    });
  });

  it('charge4_stillOk', () => {
    chargeTimes('a', [0, 1, 2, 3]);
    expect(loginBudget.check('a', 10)).toEqual({ ok: true });
  });

  it('check_afterWindow_okAgain', () => {
    chargeTimes('a', [0, 0, 0, 0, 0]);
    expect(loginBudget.check('a', 15 * MINUTE)).toEqual({ ok: true });
  });

  it('addresses_areSeparate', () => {
    chargeTimes('a', [0, 0, 0, 0, 0]);
    expect(loginBudget.check('b', 1)).toEqual({ ok: true });
  });

  it('clear_onlyThatAddress', () => {
    chargeTimes('a', [0, 0, 0, 0, 0]);
    chargeTimes('b', [0, 0, 0, 0, 0]);
    loginBudget.clear('a');
    expect(loginBudget.check('a', 1)).toEqual({ ok: true });
    expect(loginBudget.check('b', 1).ok).toBe(false);
  });

  it('clockSteppedBack_windowRestarts', () => {
    chargeTimes('a', [100 * SECOND, 100 * SECOND, 100 * SECOND, 100 * SECOND, 100 * SECOND]);
    expect(loginBudget.check('a', 50 * SECOND)).toEqual({ ok: true });
  });

  it('manyAddresses_tableStaysBounded_oldestDropped', () => {
    chargeTimes('first', [0, 0, 0, 0, 0]);
    for (let i = 0; i < 10_000; i += 1) loginBudget.charge(`k${i}`, 0);
    expect(loginBudget.size()).toBe(10_000);
    expect(loginBudget.check('first', 1)).toEqual({ ok: true });
  });
});
