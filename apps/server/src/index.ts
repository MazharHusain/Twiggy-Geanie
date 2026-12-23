import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { config } from "dotenv";
import express, { type Express } from "express";
import {
  addToCart,
  createEvalToken,
  getHealth,
  getProfile,
  getRestaurantMenu,
  login,
  placeOrder,
  previewOrder,
  removeCartItem,
  searchRestaurants,
  signup,
  unauthorized,
  updateCartItem,
  updateProfile,
  viewCart,
} from "@twiggy/core";
import { createDb, type Database } from "@twiggy/db";
import { errorHandler, requireAuth, type AuthenticatedRequest } from "./middleware.js";
import { createRateLimiter } from "./rateLimit.js";

export interface AppOptions {
  authRateLimitMax?: number;
  authRateLimitWindowMs?: number;
  evalRateLimitMax?: number;
  evalRateLimitWindowMs?: number;
  /** Number of trusted reverse-proxy hops (0 disables). Never trusts blindly. */
  trustProxy?: number;
}

function parseTrustProxyEnv(raw: string | undefined): number {
  if (!raw || raw === "false" || raw === "0") return 0;
  const n = Number(raw);
  if (Number.isInteger(n) && n > 0 && n <= 10) return n;
  return 1;
}

export function createApp(db?: Database, options: AppOptions = {}): Express {
  const app = express();
  const trustProxy = options.trustProxy ?? parseTrustProxyEnv(process.env.TRUST_PROXY ?? "1");
  app.set("trust proxy", trustProxy === 0 ? false : trustProxy);
  app.use(express.json());

  app.get("/health", (_req, res) => {
    res.json(getHealth("twiggy-server"));
  });

  if (db) {
    const authLimiter = createRateLimiter({
      windowMs: options.authRateLimitWindowMs ?? 60_000,
      max: options.authRateLimitMax ?? 10,
    });
    const evalLimiter = createRateLimiter({
      windowMs: options.evalRateLimitWindowMs ?? 60_000,
      max: options.evalRateLimitMax ?? 120,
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

    app.post("/api/eval/token", evalLimiter, async (req, res, next) => {
      try {
        const result = await createEvalToken(db, req.body);
        res.status(201).json(result);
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

    app.get("/api/restaurants", auth, async (req: AuthenticatedRequest, res, next) => {
      try {
        if (!req.user) throw unauthorized();
        const result = await searchRestaurants(db, req.user.userId, req.query);
        res.json(result);
      } catch (err) {
        next(err);
      }
    });

    app.get("/api/restaurants/:id/menu", auth, async (req: AuthenticatedRequest, res, next) => {
      try {
        if (!req.user) throw unauthorized();
        const restaurantId = String(req.params.id ?? "");
        const result = await getRestaurantMenu(db, req.user.userId, restaurantId, req.query);
        res.json(result);
      } catch (err) {
        next(err);
      }
    });

    app.get("/api/cart", auth, async (req: AuthenticatedRequest, res, next) => {
      try {
        if (!req.user) throw unauthorized();
        const result = await viewCart(db, req.user.userId);
        res.json(result);
      } catch (err) {
        next(err);
      }
    });

    app.post("/api/cart/items", auth, async (req: AuthenticatedRequest, res, next) => {
      try {
        if (!req.user) throw unauthorized();
        const result = await addToCart(db, req.user.userId, req.body);
        res.json(result);
      } catch (err) {
        next(err);
      }
    });

    app.patch("/api/cart/items/:dishId", auth, async (req: AuthenticatedRequest, res, next) => {
      try {
        if (!req.user) throw unauthorized();
        const dishId = String(req.params.dishId ?? "");
        const result = await updateCartItem(db, req.user.userId, dishId, req.body);
        res.json(result);
      } catch (err) {
        next(err);
      }
    });

    app.delete("/api/cart/items/:dishId", auth, async (req: AuthenticatedRequest, res, next) => {
      try {
        if (!req.user) throw unauthorized();
        const dishId = String(req.params.dishId ?? "");
        const result = await removeCartItem(db, req.user.userId, dishId);
        res.json(result);
      } catch (err) {
        next(err);
      }
    });

    app.post("/api/orders/preview", auth, async (req: AuthenticatedRequest, res, next) => {
      try {
        if (!req.user) throw unauthorized();
        const result = await previewOrder(db, req.user.userId);
        res.json(result);
      } catch (err) {
        next(err);
      }
    });

    app.post("/api/orders", auth, async (req: AuthenticatedRequest, res, next) => {
      try {
        if (!req.user) throw unauthorized();
        const result = await placeOrder(db, req.user.userId, req.body);
        res.status(201).json(result);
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
  pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;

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
