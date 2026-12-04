import { beforeEach } from 'vitest';
import { loginBudget } from '../src/lib/loginBudget.js';
import { loginThrottle } from '../src/lib/loginThrottle.js';

beforeEach(() => {
  loginThrottle.reset();
  loginBudget.reset();
});
