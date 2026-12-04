import { STATUS_CODES } from 'node:http';
import { type NextFunction, type Request, type Response } from 'express';
import { isHttpError } from 'http-errors';
import type { ApiErrorBody } from '@cocktail/shared';
import { isAppError, TooManyRequestsError, ValidationError } from '../lib/errors.js';
import { logger } from '../lib/logger.js';

const BODY_PARSER_MESSAGES: Record<string, string> = {
  'entity.parse.failed': 'Invalid JSON',
  'entity.too.large': 'Request too large',
  'charset.unsupported': 'Unsupported content type',
  'encoding.unsupported': 'Unsupported content type',
};

function standardText(status: number): string {
  return STATUS_CODES[status] ?? 'Bad Request';
}

/** A 4xx status carried by a library error (e.g. the URIError from a malformed path). */
function clientStatusOf(err: unknown): number | undefined {
  if (typeof err !== 'object' || err === null) return undefined;
  const { status, statusCode } = err as { status?: unknown; statusCode?: unknown };
  for (const value of [status, statusCode]) {
    if (typeof value === 'number' && value >= 400 && value <= 499) return value;
  }
  return undefined;
}

function bodyFor(err: unknown): ApiErrorBody | undefined {
  if (isAppError(err)) {
    return {
      status: err.status,
      message: err.message,
      ...(err instanceof ValidationError ? { errors: err.errors } : {}),
      ...(err instanceof TooManyRequestsError ? { retryAfterSeconds: err.retryAfterSeconds } : {}),
    };
  }
  if (isHttpError(err)) {
    // body-parser errors carry a string type and a message that can quote the
    // request body; answer and log a fixed text instead. The app's own
    // createError calls have no type and keep their message.
    if (typeof err.type === 'string') {
      return {
        status: err.status,
        message: BODY_PARSER_MESSAGES[err.type] ?? standardText(err.status),
      };
    }
    // http-errors marks 5xx as not exposed: their message can hold a file path.
    return { status: err.status, message: err.expose ? err.message : standardText(err.status) };
  }
  const status = clientStatusOf(err);
  if (status !== undefined) {
    return { status, message: standardText(status) };
  }
  return undefined;
}

export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction): void {
  const known = bodyFor(err);

  if (err instanceof TooManyRequestsError && known) {
    // Expected during a cooldown; authService writes a single log line per window.
    res.set('Retry-After', String(err.retryAfterSeconds));
    res.status(known.status).json(known);
    return;
  }

  if (known) {
    if (known.status >= 500) {
      logger.error('Request failed', { method: req.method, path: req.path, status: known.status });
    } else {
      // 4xx are client mistakes — worth noting, not worth alarming about. One
      // line and no stack, so a flood of junk requests cannot flood the logs.
      logger.warn('Request rejected', {
        method: req.method,
        path: req.path,
        status: known.status,
        message: known.message,
      });
    }
    res.status(known.status).json(known);
    return;
  }

  logger.error('Unhandled error', {
    method: req.method,
    path: req.path,
    error: err instanceof Error ? err.message : String(err),
    stack: err instanceof Error ? err.stack : undefined,
  });

  const body: ApiErrorBody = { status: 500, message: 'Internal Server Error' };
  res.status(500).json(body);
}
