import type { RequestHandler } from "express";
import { AppError } from "@twiggy/core";

export interface RateLimiterOptions {
  windowMs: number;
  max: number;
}

export function createRateLimiter(options: RateLimiterOptions): RequestHandler {
  const hits = new Map<string, { count: number; resetAt: number }>();
  const MAX_TRACKED_KEYS = 10_000;

  return (req, _res, next) => {
    const now = Date.now();
    if (hits.size > MAX_TRACKED_KEYS) {
      for (const [k, v] of hits) {
        if (v.resetAt <= now) hits.delete(k);
      }
    }
    const key = req.ip ?? req.socket.remoteAddress ?? "unknown";
    const entry = hits.get(key);

    if (!entry || entry.resetAt <= now) {
      hits.set(key, { count: 1, resetAt: now + options.windowMs });
      next();
      return;
    }

    if (entry.count >= options.max) {
      next(new AppError("RATE_LIMITED", "Too many requests, please try again later", 429));
      return;
    }

    entry.count += 1;
    next();
  };
}
