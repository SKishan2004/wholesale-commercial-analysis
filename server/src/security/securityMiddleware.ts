import { Request, Response, NextFunction } from 'express';

const SENSITIVE_KEY_PATTERN = /password|passhash|token|secret|authorization|cookie|apikey|api_key|csrf/i;

/**
 * Recursively redacts sensitive fields before logging or storing audit diffs.
 */
export function redactSensitive<T = any>(input: T): T {
  if (input === null || input === undefined) return input;
  if (typeof input !== 'object') return input;
  if (Array.isArray(input)) {
    return input.map(item => redactSensitive(item)) as unknown as T;
  }
  const output: Record<string, any> = {};
  for (const [key, val] of Object.entries(input as Record<string, any>)) {
    if (SENSITIVE_KEY_PATTERN.test(key)) {
      output[key] = '[REDACTED]';
    } else if (val && typeof val === 'object') {
      output[key] = redactSensitive(val);
    } else {
      output[key] = val;
    }
  }
  return output as T;
}

/**
 * Parses HTTP Cookie header safely without extra dependencies.
 */
export function parseCookies(cookieHeader?: string): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  for (const pair of cookieHeader.split(';')) {
    const idx = pair.indexOf('=');
    if (idx <= 0) continue;
    const key = pair.slice(0, idx).trim();
    const val = pair.slice(idx + 1).trim();
    try {
      result[key] = decodeURIComponent(val);
    } catch {
      result[key] = val;
    }
  }
  return result;
}

/**
 * Enterprise HTTP Security Headers (no extra helmet dependency required).
 * Compatible with Vite SPA production assets, ECharts canvas/SVG, and local blob downloads.
 */
export function securityHeadersMiddleware(_req: Request, res: Response, next: NextFunction) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-XSS-Protection', '0');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; frame-ancestors 'none'"
  );
  next();
}

/**
 * Simple in-memory sliding-window rate limiter per client IP.
 */
export function createRateLimiter(options: {
  windowMs: number;
  maxRequests: number;
  message?: string;
  keyPrefix?: string;
}) {
  const hits = new Map<string, number[]>();

  // Periodic garbage collection
  const timer = setInterval(() => {
    const cutoff = Date.now() - options.windowMs;
    for (const [k, list] of hits.entries()) {
      const recent = list.filter(ts => ts > cutoff);
      if (recent.length === 0) hits.delete(k);
      else hits.set(k, recent);
    }
  }, Math.max(60_000, options.windowMs));
  timer.unref?.();

  return (req: Request, res: Response, next: NextFunction) => {
    if (process.env.NODE_ENV === 'test' && process.env.ENABLE_RATE_LIMIT_IN_TEST !== 'true') {
      return next();
    }
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const key = `${options.keyPrefix || 'api'}:${ip}`;
    const now = Date.now();
    const cutoff = now - options.windowMs;
    const recent = (hits.get(key) || []).filter(ts => ts > cutoff);

    if (recent.length >= options.maxRequests) {
      res.setHeader('Retry-After', String(Math.ceil(options.windowMs / 1000)));
      return res.status(429).json({
        error: options.message || 'Too many requests. Please wait before retrying.'
      });
    }

    recent.push(now);
    hits.set(key, recent);
    next();
  };
}

/**
 * Global safe error handler — never exposes stack traces or internal DB details to clients.
 */
export function safeErrorHandler(err: any, _req: Request, res: Response, _next: NextFunction) {
  const status = Number(err?.statusCode || err?.status || 500);
  const safeStatus = status >= 400 && status < 600 ? status : 500;
  const isMulter = err?.name === 'MulterError';
  const message = isMulter
    ? err.code === 'LIMIT_FILE_SIZE'
      ? 'Uploaded file exceeds the 25 MB size limit.'
      : 'Invalid file upload request.'
    : safeStatus >= 500
      ? 'An internal server error occurred. Please contact your administrator.'
      : String(err?.message || 'Request failed.');

  if (safeStatus >= 500) {
    console.error('❌ SafeErrorHandler caught:', {
      name: err?.name,
      message: err?.message
    });
  }

  if (res.headersSent) return;
  res.status(safeStatus).json({ error: message });
}
