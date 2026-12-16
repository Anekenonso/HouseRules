/**
 * Database URL resolution.
 *
 * Neon/Vercel normally injects DATABASE_URL (pooled) and
 * DATABASE_URL_UNPOOLED (direct), plus legacy POSTGRES_* aliases.
 * When the Neon storage resource is named (ours: houserules-db),
 * Vercel prefixes them: HOUSERULES_DB_DATABASE_URL and
 * HOUSERULES_DB_DATABASE_URL_UNPOOLED. Standard names win.
 * A manually-created empty/placeholder DATABASE_URL must not shadow a
 * working alias, so candidates are tried in order and only a real
 * postgres:// URL counts. Diagnostics expose variable NAMES only,
 * never values.
 */
export const DATABASE_ENV_CANDIDATES = [
  "DATABASE_URL",
  "HOUSERULES_DB_DATABASE_URL",
  "POSTGRES_URL",
  "DATABASE_URL_UNPOOLED",
  "HOUSERULES_DB_DATABASE_URL_UNPOOLED",
  "POSTGRES_URL_NON_POOLING",
] as const;

export type DatabaseEnvName = (typeof DATABASE_ENV_CANDIDATES)[number];

export interface DatabaseEnvResolution {
  url: string | null;
  source: DatabaseEnvName | null;
  /** Candidate names present with a non-empty value (names only). */
  present: DatabaseEnvName[];
  /** Candidate names present but empty/placeholder/invalid (names only). */
  ignored: DatabaseEnvName[];
}

function usable(value: string | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim().replace(/^["']|["']$/g, "");
  if (!/^postgres(ql)?:\/\//i.test(trimmed)) return null;
  if (/redacted|replace|example\.invalid/i.test(trimmed)) return null;
  return trimmed;
}

export function resolveDatabaseEnv(
  env: Record<string, string | undefined> = process.env,
): DatabaseEnvResolution {
  const present: DatabaseEnvName[] = [];
  const ignored: DatabaseEnvName[] = [];
  let url: string | null = null;
  let source: DatabaseEnvName | null = null;
  for (const name of DATABASE_ENV_CANDIDATES) {
    const raw = env[name];
    if (raw === undefined) continue;
    const candidate = usable(raw);
    if (candidate) {
      present.push(name);
      if (!url) {
        url = candidate;
        source = name;
      }
    } else {
      ignored.push(name);
    }
  }
  return { url, source, present, ignored };
}
