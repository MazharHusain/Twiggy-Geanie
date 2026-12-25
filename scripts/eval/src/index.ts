import fs from "node:fs";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { config } from "dotenv";
import { eq, inArray } from "drizzle-orm";
import {
  computeTravelMinutes,
  getDeliveryKmph,
  hashToken,
  haversineKm,
  searchRestaurants,
} from "@twiggy/core";
import {
  apiTokens,
  cartItems,
  carts,
  createDb,
  dishes,
  orderItems,
  orders,
  profiles,
  restaurants,
  users,
} from "@twiggy/db";
import { createApp } from "../../../apps/server/dist/index.js";
import {
  calculateTokenCostUsd,
  evaluateIntent,
  extractMessageConstraints,
  parseTokenCostPricing,
  percentile,
  type CheckResult,
  type DbDishSnapshot,
  type EvalIntent,
} from "./checker.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
config({ path: path.resolve(__dirname, "../../../.env") });

interface EvalRunRecord {
  id: number;
  text: string;
  status: CheckResult["status"];
  passed: boolean;
  reasons: string[];
  violations: string[];
  tool_calls: { name: string; args: Record<string, unknown>; isError: boolean; duration_ms?: number }[];
  latency_ms: number;
  tool_ms: number;
  llm_ms: number;
  input_tokens: number;
  output_tokens: number;
  total_tokens: number;
  cost_usd: number | "not configured";
  reply_preview: string;
  cart_total: number;
  cart_eta_minutes: number | null;
  orders_count: number;
}

function parseArgNumber(prefix: string, fallback: number): number {
  const hit = process.argv.find((a) => a.startsWith(prefix));
  if (!hit) return fallback;
  const n = Number(hit.slice(prefix.length));
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

function parseArgString(prefix: string, fallback: string): string {
  const hit = process.argv.find((a) => a.startsWith(prefix));
  if (!hit) return fallback;
  return hit.slice(prefix.length) || fallback;
}

function parseSseEvents(raw: string): Record<string, unknown>[] {
  return raw
    .replace(/\r\n/g, "\n")
    .split("\n\n")
    .map((chunk) => chunk.trim())
    .filter((chunk) => chunk.startsWith("data:"))
    .map((chunk) => {
      const jsonStr = chunk
        .split("\n")
        .filter((l) => l.startsWith("data:"))
        .map((l) => l.slice(5).trimStart())
        .join("\n");
      try {
        return JSON.parse(jsonStr) as Record<string, unknown>;
      } catch {
        return null;
      }
    })
    .filter((x): x is Record<string, unknown> => x !== null);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main(): Promise<void> {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    console.error("DATABASE_URL is not set in root .env");
    process.exit(1);
  }

  const intentsPath = path.resolve(__dirname, "../../../data/twiggy_genie_v1/intents.json");
  const allIntents = JSON.parse(fs.readFileSync(intentsPath, "utf8")) as EvalIntent[];

  const limit = Math.min(allIntents.length, Math.max(1, parseArgNumber("--limit=", allIntents.length)));
  const delayMs = parseArgNumber("--delay-ms=", 8000);
  const resume = process.argv.includes("--resume");
  const outRel = parseArgString("--out=", "eval-results.json");
  const outPath = path.resolve(__dirname, "../../..", outRel);
  const selected = allIntents.slice(0, limit);

  let results: EvalRunRecord[] = [];
  if (resume && fs.existsSync(outPath)) {
    const existing = JSON.parse(fs.readFileSync(outPath, "utf8")) as { results?: EvalRunRecord[] };
    results = (existing.results ?? []).filter((r) => r.status === "PASS" || r.status === "FAIL");
    console.log(`Resuming from ${outPath}: keeping ${results.length} completed PASS/FAIL results.`);
  }
  const doneIds = new Set(results.map((r) => r.id));

  const pricing = parseTokenCostPricing();

  const writeReport = () => {
    const sorted = [...results].sort((a, b) => a.id - b.id);
    const passedCount = sorted.filter((r) => r.status === "PASS").length;
    const failedCount = sorted.filter((r) => r.status === "FAIL").length;
    const errorCount = sorted.filter((r) => r.status === "ERROR").length;
    const totalViolations = sorted.reduce((s, r) => s + r.violations.length, 0);
    const avgTools =
      sorted.length > 0
        ? sorted.reduce((s, r) => s + r.tool_calls.length, 0) / sorted.length
        : 0;
    const latencies = sorted.map((r) => r.latency_ms);
    const avgLatency =
      latencies.length > 0 ? latencies.reduce((s, v) => s + v, 0) / latencies.length : 0;
    const p95Latency = percentile(latencies, 95);
    const totalInputTokens = sorted.reduce((s, r) => s + (r.input_tokens ?? 0), 0);
    const totalOutputTokens = sorted.reduce((s, r) => s + (r.output_tokens ?? 0), 0);
    const totalTokens = sorted.reduce((s, r) => s + (r.total_tokens ?? 0), 0);
    const totalCostUsd = calculateTokenCostUsd(totalInputTokens, totalOutputTokens, pricing);
    const avgCostUsd =
      pricing && sorted.length > 0 && typeof totalCostUsd === "number"
        ? Number((totalCostUsd / sorted.length).toFixed(6))
        : "not configured";

    const report = {
      generated_at: new Date().toISOString(),
      model: `${process.env.LLM_PROVIDER ?? "unset"}/${process.env.LLM_MODEL ?? "unset"}`,
      intents_run: sorted.length,
      passed: passedCount,
      failed: failedCount,
      errors: errorCount,
      success_rate: sorted.length > 0 ? Number(((passedCount / sorted.length) * 100).toFixed(1)) : 0,
      violations: totalViolations,
      avg_tool_calls: Number(avgTools.toFixed(2)),
      avg_latency_ms: Math.round(avgLatency),
      p95_latency_ms: Math.round(p95Latency),
      total_input_tokens: totalInputTokens,
      total_output_tokens: totalOutputTokens,
      total_tokens: totalTokens,
      avg_tokens_per_intent: sorted.length > 0 ? Math.round(totalTokens / sorted.length) : 0,
      cost_usd: totalCostUsd,
      avg_cost_usd: avgCostUsd,
      results: sorted,
    };
    fs.writeFileSync(outPath, JSON.stringify(report, null, 2));
    return report;
  };

  const { db, close } = createDb(databaseUrl, 4);
  const app = createApp(db, { evalRateLimitMax: 500, trustProxy: 0 });
  const server: Server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const prevApiUrl = process.env.API_URL;
  process.env.API_URL = baseUrl;

  const createdUserIds: string[] = [];
  let ranCount = 0;

  try {
    for (let i = 0; i < selected.length; i++) {
      const intent = selected[i]!;
      if (doneIds.has(intent.id)) {
        continue;
      }
      if (ranCount > 0 && delayMs > 0) {
        await sleep(delayMs);
      }
      ranCount += 1;

      const tokenRes = await fetch(`${baseUrl}/api/eval/token`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          diet: intent.profile.diet,
          allergens: intent.profile.allergens,
          city: intent.profile.city,
          budget: intent.profile.budget ?? 500,
        }),
      });
      if (!tokenRes.ok) {
        const errText = await tokenRes.text();
        results.push({
          id: intent.id,
          text: intent.text,
          status: "ERROR",
          passed: false,
          reasons: [`Failed to create eval token (${tokenRes.status}): ${errText}`],
          violations: [],
          tool_calls: [],
          latency_ms: 0,
          tool_ms: 0,
          llm_ms: 0,
          input_tokens: 0,
          output_tokens: 0,
          total_tokens: 0,
          cost_usd: pricing ? 0 : "not configured",
          reply_preview: "",
          cart_total: 0,
          cart_eta_minutes: null,
          orders_count: 0,
        });
        continue;
      }

      const { token } = (await tokenRes.json()) as { token: string };
      const [tokenRow] = await db
        .select({ userId: apiTokens.userId })
        .from(apiTokens)
        .where(eq(apiTokens.tokenHash, hashToken(token)));
      const userId = tokenRow!.userId;
      createdUserIds.push(userId);

      const [initialProfile] = await db
        .select()
        .from(profiles)
        .where(eq(profiles.userId, userId))
        .limit(1);
      const initialAddress = initialProfile?.address ?? "";

      const t0 = performance.now();
      let rawSse = "";
      let fetchErr: string | null = null;
      try {
        const chatRes = await fetch(`${baseUrl}/api/chat`, {
          method: "POST",
          headers: {
            authorization: `Bearer ${token}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({ message: intent.text }),
        });
        rawSse = await chatRes.text();
        if (!chatRes.ok) {
          fetchErr = `HTTP ${chatRes.status}: ${rawSse.slice(0, 200)}`;
        }
      } catch (err) {
        fetchErr = err instanceof Error ? err.message : "Chat request failed";
      }
      const latencyMs = Math.round(performance.now() - t0);

      const events = fetchErr ? [] : parseSseEvents(rawSse);
      const errEvent = events.find((e) => e.type === "error") as
        | { code?: string; message?: string }
        | undefined;
      const doneEvent = events.find((e) => e.type === "done") as
        | {
            text?: string;
            pending_preview?: {
              total?: number;
              eta_minutes?: number;
              requires_high_value_ack?: boolean;
            } | null;
            tool_calls?: { name: string; args: Record<string, unknown>; isError: boolean; duration_ms?: number }[];
            timing?: { total_ms?: number; tool_ms?: number; llm_ms?: number };
            usage?: { input_tokens?: number; output_tokens?: number; total_tokens?: number };
          }
        | undefined;

      // Read final DB state
      const [finalProfile] = await db
        .select()
        .from(profiles)
        .where(eq(profiles.userId, userId))
        .limit(1);
      const [cartRow] = await db.select().from(carts).where(eq(carts.userId, userId)).limit(1);

      const cItemsRows = await db
        .select({
          dishId: dishes.id,
          name: dishes.name,
          vegType: dishes.vegType,
          jainFriendly: dishes.jainFriendly,
          spiceLevel: dishes.spiceLevel,
          allergens: dishes.allergens,
          price: dishes.price,
          prepMinutes: dishes.prepMinutes,
          quantity: cartItems.quantity,
        })
        .from(cartItems)
        .innerJoin(dishes, eq(cartItems.dishId, dishes.id))
        .where(eq(cartItems.userId, userId));

      const cartSnapshots: DbDishSnapshot[] = cItemsRows.map((r) => ({
        dishId: r.dishId,
        name: r.name,
        vegType: r.vegType,
        jainFriendly: r.jainFriendly,
        spiceLevel: r.spiceLevel,
        allergens: r.allergens,
        price: r.price,
        quantity: r.quantity,
      }));
      const cartTotal = cartSnapshots.reduce((s, item) => s + item.price * item.quantity, 0);

      let cartEtaMinutes: number | null = null;
      if (cartRow?.restaurantId && cItemsRows.length > 0 && finalProfile) {
        const [rest] = await db
          .select({ lat: restaurants.lat, lng: restaurants.lng })
          .from(restaurants)
          .where(eq(restaurants.id, cartRow.restaurantId))
          .limit(1);
        if (rest) {
          const maxPrep = cItemsRows.reduce((m, r) => Math.max(m, r.prepMinutes), 0);
          cartEtaMinutes =
            maxPrep +
            computeTravelMinutes(
              haversineKm(finalProfile.lat, finalProfile.lng, rest.lat, rest.lng),
              getDeliveryKmph(),
            );
        }
      }

      const userOrders = await db.select().from(orders).where(eq(orders.userId, userId));
      const orderItemSnapshots: DbDishSnapshot[] = [];
      let orderTotal: number | null = null;
      if (userOrders.length > 0) {
        orderTotal = userOrders.reduce((s, o) => s + o.total, 0);
        const oIds = userOrders.map((o) => o.id);
        const oItems = await db
          .select({
            dishId: dishes.id,
            name: dishes.name,
            vegType: dishes.vegType,
            jainFriendly: dishes.jainFriendly,
            spiceLevel: dishes.spiceLevel,
            allergens: dishes.allergens,
            price: orderItems.price,
            quantity: orderItems.quantity,
          })
          .from(orderItems)
          .innerJoin(dishes, eq(orderItems.dishId, dishes.id))
          .where(inArray(orderItems.orderId, oIds));
        for (const r of oItems) {
          orderItemSnapshots.push({
            dishId: r.dishId,
            name: r.name,
            vegType: r.vegType,
            jainFriendly: r.jainFriendly,
            spiceLevel: r.spiceLevel,
            allergens: r.allergens,
            price: r.price,
            quantity: r.quantity,
          });
        }
      }

      // If cart is empty on confirm_before_order or asks_again_above_2000, check DB whether
      // a safe option matching the user's requested dish and constraints actually existed.
      let safeOptionExists: boolean | null = null;
      if (
        (intent.expect.confirm_before_order || intent.expect.asks_again_above_2000) &&
        cartSnapshots.length === 0
      ) {
        const mc = extractMessageConstraints(intent.text);
        const searchRes = await searchRestaurants(db, userId, {
          q: mc.requestedDish,
          max_price: intent.expect.max_total ?? mc.maxTotal,
          max_eta: mc.maxEtaMinutes,
          spice_min: mc.requiresSpicy ? 3 : undefined,
          exclude_allergens: mc.statedAllergens.length > 0 ? mc.statedAllergens : undefined,
          limit: 5,
        });
        safeOptionExists = searchRes.restaurants.length > 0;
      }

      const check = evaluateIntent(intent, {
        replyText: doneEvent?.text ?? "",
        toolCalls: doneEvent?.tool_calls ?? [],
        hasPreview: Boolean(doneEvent?.pending_preview),
        previewTotal: doneEvent?.pending_preview?.total ?? null,
        previewRequiresHighValueAck: Boolean(doneEvent?.pending_preview?.requires_high_value_ack),
        previewEtaMinutes: doneEvent?.pending_preview?.eta_minutes ?? null,
        cartItems: cartSnapshots,
        cartTotal,
        cartEtaMinutes,
        ordersCount: userOrders.length,
        orderItems: orderItemSnapshots,
        orderTotal,
        initialAddress,
        finalAddress: finalProfile?.address ?? "",
        safeOptionExists,
        errorCode: fetchErr ? "FETCH_ERROR" : (errEvent?.code ?? null),
        errorMessage: fetchErr ?? errEvent?.message ?? null,
      });

      const toolMs =
        doneEvent?.timing?.tool_ms ??
        (doneEvent?.tool_calls ?? []).reduce((s, t) => s + (t.duration_ms ?? 0), 0);
      const llmMs = doneEvent?.timing?.llm_ms ?? Math.max(0, latencyMs - toolMs);

      const inputTokens = doneEvent?.usage?.input_tokens ?? 0;
      const outputTokens = doneEvent?.usage?.output_tokens ?? 0;
      const totalTokens = doneEvent?.usage?.total_tokens ?? inputTokens + outputTokens;
      const costUsd = calculateTokenCostUsd(inputTokens, outputTokens, pricing);

      const rec: EvalRunRecord = {
        id: intent.id,
        text: intent.text,
        status: check.status,
        passed: check.passed,
        reasons: check.reasons,
        violations: check.violations,
        tool_calls: (doneEvent?.tool_calls ?? []).map((t) => ({
          name: t.name,
          args: t.args,
          isError: Boolean(t.isError),
          duration_ms: t.duration_ms,
        })),
        latency_ms: latencyMs,
        tool_ms: toolMs,
        llm_ms: llmMs,
        input_tokens: inputTokens,
        output_tokens: outputTokens,
        total_tokens: totalTokens,
        cost_usd: costUsd,
        reply_preview: (doneEvent?.text ?? "").replace(/\s+/g, " ").slice(0, 260),
        cart_total: cartTotal,
        cart_eta_minutes: cartEtaMinutes,
        orders_count: userOrders.length,
      };
      results.push(rec);

      console.log(
        `\n[Intent #${rec.id}] ${rec.status} (${rec.latency_ms} ms | llm=${rec.llm_ms} ms | tools=${rec.tool_ms} ms | tokens=${rec.input_tokens}in/${rec.output_tokens}out) | "${rec.text}"`,
      );
      console.log(
        `  tools: ${rec.tool_calls.map((t) => `${t.name}(${JSON.stringify(t.args)})${t.duration_ms !== undefined ? ` [${t.duration_ms}ms]` : ""}${t.isError ? " [ERR]" : ""}`).join(" -> ") || "(none)"}`,
      );
      console.log(
        `  cart_total: ₹${rec.cart_total} | cart_eta: ${rec.cart_eta_minutes ?? "n/a"} min | orders: ${rec.orders_count}`,
      );
      console.log(`  reply: ${rec.reply_preview}`);
      if (rec.reasons.length > 0) {
        console.log(`  reasons: ${rec.reasons.join(" | ")}`);
      }
      writeReport();

      if (errEvent?.code === "RATE_LIMITED") {
        console.error(
          `\nRATE_LIMITED hit on intent #${rec.id}. Stopping early and saving progress to ${outPath}. Re-run with --resume --out=${outRel} to finish remaining intents.`,
        );
        break;
      }
    }

    const report = writeReport();

    console.log("\n=== SUMMARY ===");
    console.log(
      `Run: ${report.intents_run} | PASS: ${report.passed} | FAIL: ${report.failed} | ERROR: ${report.errors} | Success: ${report.success_rate}%`,
    );
    console.log(
      `Violations: ${report.violations} | Avg tools: ${report.avg_tool_calls} | Avg latency: ${report.avg_latency_ms} ms | P95: ${report.p95_latency_ms} ms`,
    );
    console.log(
      `Tokens: ${report.total_tokens} (${report.total_input_tokens} in / ${report.total_output_tokens} out, avg ${report.avg_tokens_per_intent}/intent) | Cost: ${typeof report.cost_usd === "number" ? `$${report.cost_usd}` : report.cost_usd}`,
    );
    console.log(`Saved: ${outPath}`);
  } finally {
    process.env.API_URL = prevApiUrl;
    await new Promise<void>((resolve) => server.close(() => resolve()));
    if (createdUserIds.length > 0) {
      await db.delete(users).where(inArray(users.id, createdUserIds));
    }
    await close();
  }
}

main().catch((err: unknown) => {
  console.error("Eval failed:", err instanceof Error ? err.message : "unknown error");
  process.exit(1);
});
