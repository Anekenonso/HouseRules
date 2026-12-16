import { neon } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-http";
import { resolveDatabaseEnv } from "./env";
import * as schema from "./schema";
/** Server-only. Throws clearly when no usable database URL is configured; demo needs no DB. */
export function db(url: string | null = resolveDatabaseEnv().url) {
  if (!url) throw new Error("DATABASE_URL is not configured");
  return drizzle(neon(url), { schema });
}
