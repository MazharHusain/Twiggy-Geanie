import type { ErrorRequestHandler, Request, RequestHandler } from "express";
import { AppError, resolveUserByToken, unauthorized, type AuthenticatedUser } from "@twiggy/core";
import type { Database } from "@twiggy/db";

export interface AuthenticatedRequest extends Request {
  user?: AuthenticatedUser;
}

export function extractBearerToken(authHeader: string | undefined): string | null {
  if (!authHeader) return null;
  const match = /^Bearer\s+(\S+)$/i.exec(authHeader.trim());
  return match?.[1] ?? null;
}

export function requireAuth(db: Database): RequestHandler {
  return async (req: AuthenticatedRequest, _res, next) => {
    try {
      const token = extractBearerToken(req.headers.authorization);
      if (!token) {
        next(unauthorized("Missing or malformed Authorization header"));
        return;
      }
      req.user = await resolveUserByToken(db, token);
      next();
    } catch (err) {
      next(err);
    }
  };
}

export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof AppError) {
    res.status(err.status).json({
      error: {
        code: err.code,
        message: err.message,
      },
    });
    return;
  }

  if (
    err &&
    typeof err === "object" &&
    "type" in err &&
    (err as { type?: unknown }).type === "entity.too.large"
  ) {
    res.status(413).json({
      error: {
        code: "VALIDATION",
        message: "Request body too large",
      },
    });
    return;
  }

  if (err instanceof SyntaxError && "body" in err) {
    res.status(400).json({
      error: {
        code: "VALIDATION",
        message: "Invalid JSON body",
      },
    });
    return;
  }

  console.error("Unhandled server error:", err instanceof Error ? err.message : "unknown");
  res.status(500).json({
    error: {
      code: "VALIDATION",
      message: "Internal server error",
    },
  });
};
