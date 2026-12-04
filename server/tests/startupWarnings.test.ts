import { describe, it, expect } from 'vitest';
import { startupWarnings } from '../src/config/startupWarnings.js';

describe('startupWarnings', () => {
  it('production_weakHashAllowed_oneWarning', () => {
    const warnings = startupWarnings({ NODE_ENV: 'production', ALLOW_WEAK_ADMIN_HASH: true });
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('ALLOW_WEAK_ADMIN_HASH');
  });

  it('production_weakHashOff_none', () => {
    expect(startupWarnings({ NODE_ENV: 'production', ALLOW_WEAK_ADMIN_HASH: false })).toEqual([]);
  });

  it('development_weakHashAllowed_none', () => {
    expect(startupWarnings({ NODE_ENV: 'development', ALLOW_WEAK_ADMIN_HASH: true })).toEqual([]);
  });
});
