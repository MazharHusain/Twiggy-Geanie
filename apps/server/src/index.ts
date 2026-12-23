import path from "node:path";
import { fileURLToPath } from "node:url";
import { config } from "dotenv";
import express, { type Express } from "express";
import {
  getHealth,
  getProfile,
  login,
  signup,
  unauthorized,
  updateProfile,
} from "@twiggy/core";
import { createDb, type Database } from "@twiggy/db";
import { errorHandler, requireAuth, type AuthenticatedRequest } from "./middleware.js";
import { createRateLimiter } from "./rateLimit.js";

export interface AppOptions {
  authRateLimitMax?: number;
  authRateLimitWindowMs?: number;
}

export function createApp(db?: Database, options: AppOptions = {}): Express {
  const app = express();
  app.use(express.json());

  app.get("/health", (_req, res) => {
    res.json(getHealth("twiggy-server"));
  });

  if (db) {
    const authLimiter = createRateLimiter({
      windowMs: options.authRateLimitWindowMs ?? 60_000,
      max: options.authRateLimitMax ?? 10,
    });
    const auth = requireAuth(db);

    app.post("/api/auth/signup", authLimiter, async (req, res, next) => {
      try {
        const result = await signup(db, req.body);
        res.status(201).json(result);
      } catch (err) {
        next(err);
      }
    });

    app.post("/api/auth/login", authLimiter, async (req, res, next) => {
      try {
        const result = await login(db, req.body);
        res.status(200).json(result);
      } catch (err) {
        next(err);
      }
    });

    app.get("/api/profile", auth, async (req: AuthenticatedRequest, res, next) => {
      try {
        if (!req.user) throw unauthorized();
        const profile = await getProfile(db, req.user.userId);
        res.json({ profile });
      } catch (err) {
        next(err);
      }
    });

    app.put("/api/profile", auth, async (req: AuthenticatedRequest, res, next) => {
      try {
        if (!req.user) throw unauthorized();
        const profile = await updateProfile(db, req.user.userId, req.body);
        res.json({ profile });
      } catch (err) {
        next(err);
      }
    });
  }

  app.use(errorHandler);

  return app;
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const isEntrypoint =
  process.argv[1] !== undefined &&
  import.meta.url.endsWith(process.argv[1].replace(/\\/g, "/"));

if (isEntrypoint) {
  config({ path: path.resolve(__dirname, "../../../.env") });
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    console.error("DATABASE_URL is not set in environment or root .env");
    process.exit(1);
  }
  const { db } = createDb(databaseUrl);
  const port = Number(process.env.PORT ?? 3001);
  createApp(db).listen(port, () => {
    console.log(`Twiggy server listening on port ${port}`);
  });
}
