import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { env } from '../config/env.js';
import { sessionStore } from '../data/sessionStore.js';
import { logger } from '../lib/logger.js';
import { loginBudget } from '../lib/loginBudget.js';
import { loginThrottle } from '../lib/loginThrottle.js';
import { verifyPassword } from '../lib/password.js';
import { ServiceUnavailableError, TooManyRequestsError, UnauthorizedError } from '../lib/errors.js';

const TOKEN_BYTES = 32;
const DAY_MS = 86_400_000;

/** True while a password check runs: scrypt is memory-hungry, so only one at a time. */
let inFlight = false;

const sha256 = (value: string) => createHash('sha256').update(value).digest();

/** Equal-length digests, so the comparison takes the same time whatever the input. */
function sameText(a: string, b: string): boolean {
  return timingSafeEqual(sha256(a), sha256(b));
}

function tokenHash(token: string): string {
  return sha256(token).toString('hex');
}

/** Changes whenever the admin username or password hash changes. */
function credentialTag(username: string, passwordHash: string): string {
  return sha256(`${username}\n${passwordHash}`).toString('hex');
}

/** The single admin account and its sessions. */
export const authService = {
  /**
   * Checks the credentials and opens a session. The password is always
   * verified — also when the username is wrong — so the response time does
   * not reveal which of the two was wrong.
   */
  async login(
    username: string,
    password: string,
    now = Date.now(),
    clientKey = '',
  ): Promise<{ token: string; maxAgeMs: number }> {
    const { ADMIN_USERNAME, ADMIN_PASSWORD_HASH, SESSION_TTL_DAYS } = env;
    if (ADMIN_USERNAME === undefined || ADMIN_PASSWORD_HASH === undefined) {
      throw new ServiceUnavailableError('Admin login is not configured');
    }

    // No await between this check and setting the flag below.
    if (inFlight) {
      throw new TooManyRequestsError('Too many attempts — try again shortly', 1);
    }

    const budget = loginBudget.check(clientKey, now);
    if (!budget.ok) {
      // One line per window, and no client data: never the address.
      if (budget.firstRefusal) {
        logger.warn('Login refused: address budget used', {
          retryAfterSeconds: budget.retryAfterSeconds,
        });
      }
      throw new TooManyRequestsError(
        'Too many attempts — try again shortly',
        budget.retryAfterSeconds,
      );
    }

    const admission = loginThrottle.admit(now);
    if (!admission.ok) {
      // One line per window, and no client data: the throttle is global.
      if (admission.firstRefusal) {
        logger.warn('Login refused during cooldown', {
          retryAfterSeconds: admission.retryAfterSeconds,
        });
      }
      throw new TooManyRequestsError(
        'Too many attempts — try again shortly',
        admission.retryAfterSeconds,
      );
    }

    // Only an attempt the throttle admits uses the address budget.
    loginBudget.charge(clientKey, now);

    inFlight = true;
    let passwordOk: boolean;
    try {
      passwordOk = await verifyPassword(password, ADMIN_PASSWORD_HASH);
    } finally {
      inFlight = false;
    }
    if (!sameText(username, ADMIN_USERNAME) || !passwordOk) {
      // Counts only: never the address, the typed username or password, or which one was wrong.
      logger.warn('Login failed', {
        consecutiveFailures: admission.failures,
        cooldownSeconds: admission.cooldownSeconds,
      });
      throw new UnauthorizedError('Wrong username or password');
    }
    loginThrottle.succeed();
    loginBudget.clear(clientKey);

    const maxAgeMs = SESSION_TTL_DAYS * DAY_MS;
    const token = randomBytes(TOKEN_BYTES).toString('base64url');
    sessionStore.replaceAll(
      tokenHash(token),
      credentialTag(ADMIN_USERNAME, ADMIN_PASSWORD_HASH),
      now,
      now + maxAgeMs,
    );
    return { token, maxAgeMs };
  },

  logout(token: string | undefined): void {
    if (token !== undefined) sessionStore.remove(tokenHash(token));
  },

  /** Ends every session, this one included. */
  logoutAll(): void {
    sessionStore.removeAll();
  },

  /** The admin behind a session token, or undefined when it is missing or expired. */
  sessionFor(token: string | undefined, now = Date.now()): { username: string } | undefined {
    const { ADMIN_USERNAME: username, ADMIN_PASSWORD_HASH: hash } = env;
    if (token === undefined || username === undefined || hash === undefined) return undefined;
    return sessionStore.isValid(tokenHash(token), credentialTag(username, hash), now)
      ? { username }
      : undefined;
  },
};
