import express, { type Express } from 'express';
import helmet from 'helmet';
import createError from 'http-errors';
import { resolve } from 'node:path';
import { existsSync } from 'node:fs';
import { router } from './routes/index.js';
import { errorHandler } from './middleware/errorHandler.js';
import { env } from './config/env.js';
import { createRateLimiters } from './middleware/rateLimits.js';
import { apiCacheHeaders, NO_CACHE, staticCacheHeaders } from './middleware/cacheHeaders.js';

const API_PREFIX = '/api';

// Browser features the site does not use, all switched off.
const PERMISSIONS_POLICY = [
  'accelerometer',
  'autoplay',
  'camera',
  'display-capture',
  'encrypted-media',
  'fullscreen',
  'geolocation',
  'gyroscope',
  'magnetometer',
  'microphone',
  'midi',
  'payment',
  'picture-in-picture',
  'publickey-credentials-get',
  'screen-wake-lock',
  'sync-xhr',
  'usb',
  'xr-spatial-tracking',
]
  .map((feature) => `${feature}=()`)
  .join(', ');

export function createApp(): Express {
  const app = express();
  // Behind the owner's Caddy this is 1, so req.ip is the address Caddy saw —
  // never one a client wrote into X-Forwarded-For itself.
  // 0 hops becomes `false`, not 0: only then does the rate limiter report a
  // request that arrives with X-Forwarded-For — the sign of a forgotten setting.
  app.set('trust proxy', env.TRUST_PROXY_HOPS || false);

  // Security
  // The API is same-origin only (the site's own pages, and the dev proxy), so no CORS headers.
  // Style, font and image sources are overridden because helmet's defaults allow https: and inline styles.
  // X-Frame-Options is DENY so older browsers agree with frame-ancestors 'none'.
  app.use(
    helmet({
      xFrameOptions: { action: 'deny' },
      contentSecurityPolicy: {
        useDefaults: true,
        directives: {
          styleSrc: ["'self'"],
          fontSrc: ["'self'"],
          imgSrc: ["'self'", 'data:'],
          frameAncestors: ["'none'"],
        },
      },
    }),
  );
  // Browser features the site never uses are switched off.
  app.use((_req, res, next) => {
    res.set('Permissions-Policy', PERMISSIONS_POLICY);
    next();
  });

  // Per-IP limits, before any body is parsed so a refused request costs little.
  const limits = createRateLimiters();
  app.use(API_PREFIX, limits.read, limits.write, limits.login);

  // Parsing
  // The largest valid recipe is well under this; anything bigger is refused with a 413.
  app.use(express.json({ limit: '64kb' }));

  // Routes
  app.use(API_PREFIX, apiCacheHeaders, router);

  // Anything under /api that got this far does not exist. This must be
  // registered before the SPA fallback, otherwise the fallback would answer
  // unknown API calls with index.html and a misleading 200.
  app.use(API_PREFIX, (req, _res, next) => {
    next(createError(404, `Cannot ${req.method} ${API_PREFIX}${req.path}`));
  });

  // In production serve the pre-built Vite client from client/dist/
  if (env.NODE_ENV === 'production') {
    const clientDist = resolve(process.cwd(), 'client', 'dist');
    if (existsSync(clientDist)) {
      app.use(
        express.static(clientDist, {
          cacheControl: false,
          setHeaders: staticCacheHeaders(clientDist),
        }),
      );
      // Express 5 (path-to-regexp v8) no longer accepts a bare '*'; the
      // wildcard must be named.
      app.get('/{*splat}', (_req, res) => {
        res.set('Cache-Control', NO_CACHE);
        res.sendFile(resolve(clientDist, 'index.html'), { cacheControl: false });
      });
    }
  }

  // Error handler (must be last)
  app.use(errorHandler);

  return app;
}
