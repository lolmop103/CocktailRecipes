import type { Request, RequestHandler, Response } from 'express';
import { rateLimit, type RateLimitInfo } from 'express-rate-limit';
import { LOGIN_REQUEST_LIMIT, READ_LIMIT, WRITE_LIMIT } from '../config/limits.js';

const READ_METHODS = new Set(['GET', 'HEAD']);
const MESSAGE = 'Too many requests — try again in a moment';

const TRAILING_SLASHES = /\/+$/;

/** True for the login path in any form the router accepts (case, trailing slash). */
function isLoginPath(path: string): boolean {
  return path.toLowerCase().replace(TRAILING_SLASHES, '') === '/auth/login';
}

/** The library records its counters on the request under `rateLimit`. */
type LimitedRequest = Request & { rateLimit?: RateLimitInfo };

/** The same JSON error shape as every other failure, plus when to retry. */
function tooManyRequests(req: LimitedRequest, res: Response): void {
  const resetTime = req.rateLimit?.resetTime;
  const retryAfterSeconds =
    resetTime === undefined ? 1 : Math.max(1, Math.ceil((resetTime.getTime() - Date.now()) / 1000));
  res.status(429).json({ status: 429, message: MESSAGE, retryAfterSeconds });
}

const common = {
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  handler: tooManyRequests,
} as const;

/**
 * Per-IP limiters, created per app so every instance (and every test) has its
 * own in-memory counters. Paths are relative to the `/api` mount point.
 */
export function createRateLimiters(): {
  read: RequestHandler;
  write: RequestHandler;
  login: RequestHandler;
} {
  return {
    read: rateLimit({
      ...common,
      ...READ_LIMIT,
      // The container health check must never be refused.
      skip: (req) => !READ_METHODS.has(req.method) || req.path === '/health',
    }),
    write: rateLimit({
      ...common,
      ...WRITE_LIMIT,
      // Login has its own limiter below.
      skip: (req) => READ_METHODS.has(req.method) || isLoginPath(req.path),
    }),
    login: rateLimit({
      ...common,
      ...LOGIN_REQUEST_LIMIT,
      skip: (req) => !(req.method === 'POST' && isLoginPath(req.path)),
    }),
  };
}
