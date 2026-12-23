import { z } from "zod";
import { DB_PACKAGE_NAME } from "@twiggy/db";

export const CORE_PACKAGE_NAME = "@twiggy/core";

export const healthSchema = z.object({
  ok: z.boolean(),
  service: z.string(),
  dbPackage: z.string(),
});

export type HealthResponse = z.infer<typeof healthSchema>;

export function getHealth(service: string): HealthResponse {
  return healthSchema.parse({
    ok: true,
    service,
    dbPackage: DB_PACKAGE_NAME,
  });
}

export * from "./errors.js";
export * from "./constants.js";
export * from "./crypto.js";
export * from "./auth.js";
export * from "./rules.js";
export * from "./catalog.js";
export * from "./cart.js";
export * from "./orders.js";
