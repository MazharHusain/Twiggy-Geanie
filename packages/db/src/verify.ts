import path from "node:path";
import { fileURLToPath } from "node:url";
import { config } from "dotenv";
import postgres from "postgres";
import { ALL_TABLE_NAMES } from "./schema.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
config({ path: path.resolve(__dirname, "../../../.env") });

async function main(): Promise<void> {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error("DATABASE_URL is not set in environment or root .env");
    process.exit(1);
  }

  const sql = postgres(url, { max: 1, prepare: false });
  try {
    const tables = await sql<{ tablename: string; rowsecurity: boolean }[]>`
      SELECT tablename, rowsecurity
      FROM pg_tables
      WHERE schemaname = 'public'
        AND tablename = ANY(${[...ALL_TABLE_NAMES]})
      ORDER BY tablename
    `;

    const policies = await sql<{ tablename: string; policyname: string }[]>`
      SELECT tablename, policyname
      FROM pg_policies
      WHERE schemaname = 'public'
        AND tablename = ANY(${[...ALL_TABLE_NAMES]})
      ORDER BY tablename, policyname
    `;

    console.log("Tables in public schema:");
    for (const row of tables) {
      console.log(`  ${row.tablename}: rls=${row.rowsecurity}`);
    }
    console.log(`Total expected: ${ALL_TABLE_NAMES.length}, found: ${tables.length}`);
    console.log(`Public policies count: ${policies.length}`);

    const missing = ALL_TABLE_NAMES.filter((name) => !tables.some((t) => t.tablename === name));
    const rlsOff = tables.filter((t) => !t.rowsecurity).map((t) => t.tablename);

    if (missing.length > 0 || rlsOff.length > 0 || policies.length > 0) {
      console.error("Verification failed:", { missing, rlsOff, policyCount: policies.length });
      process.exit(1);
    }
    console.log("Verification passed: all tables exist with RLS enabled and no public policies.");
  } finally {
    await sql.end({ timeout: 5 });
  }
}

main().catch((err: unknown) => {
  console.error("Verification error:", err instanceof Error ? err.message : "unknown error");
  process.exit(1);
});
