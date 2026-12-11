type SupabaseEnvironment = Record<string, string | undefined>;

const HTTP_PROTOCOLS = new Set(["http:", "https:"]);

/**
 * Resolve the project URL without a localhost fallback.
 *
 * A missing URL must fail loudly instead of silently pointing a production
 * request at a non-existent local Supabase instance.
 */
export function getSupabaseUrl(env: SupabaseEnvironment = process.env): string {
  const value = env.NEXT_PUBLIC_SUPABASE_URL?.trim();

  if (!value) {
    throw new Error("Missing required Supabase environment variable: NEXT_PUBLIC_SUPABASE_URL");
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(value);
  } catch {
    throw new Error("NEXT_PUBLIC_SUPABASE_URL must be a valid absolute URL");
  }

  if (!HTTP_PROTOCOLS.has(parsedUrl.protocol) || parsedUrl.username || parsedUrl.password) {
    throw new Error("NEXT_PUBLIC_SUPABASE_URL must use HTTP(S) and must not contain credentials");
  }

  return value;
}

/**
 * The current @supabase/ssr client sends its configured key as an
 * Authorization bearer token. That value must therefore be the legacy
 * JWT-based anon key, not an sb_publishable_* key.
 *
 * Validate the public role claim as well: this variable is NEXT_PUBLIC_ and
 * must never be populated with a service-role JWT.
 */
export function getSupabaseAnonKey(env: SupabaseEnvironment = process.env): string {
  const value = env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();

  if (!value) {
    throw new Error("Missing required Supabase environment variable: NEXT_PUBLIC_SUPABASE_ANON_KEY");
  }

  const segments = value.split(".");
  if (segments.length !== 3 || segments.some((segment) => segment.length === 0)) {
    throw new Error(
      "NEXT_PUBLIC_SUPABASE_ANON_KEY must be a legacy JWT-based anon key; do not use the publishable key here",
    );
  }

  let decodedPayload: unknown;
  try {
    decodedPayload = JSON.parse(Buffer.from(segments[1], "base64url").toString("utf8")) as unknown;
  } catch {
    throw new Error("NEXT_PUBLIC_SUPABASE_ANON_KEY must contain a valid JWT payload");
  }

  if (
    typeof decodedPayload !== "object" ||
    decodedPayload === null ||
    Array.isArray(decodedPayload) ||
    !("role" in decodedPayload) ||
    decodedPayload.role !== "anon"
  ) {
    throw new Error("NEXT_PUBLIC_SUPABASE_ANON_KEY must contain the anon role, never an elevated role");
  }

  return value;
}
