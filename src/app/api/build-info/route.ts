export const dynamic = "force-static";

export interface BuildIdentityEnvironment {
  VERCEL_GIT_COMMIT_SHA?: string;
  VERCEL_ENV?: string;
  BUILD_COMMIT_SHA?: string;
  BUILD_ENVIRONMENT?: string;
  NODE_ENV?: string;
}

/**
 * Resolve the build fingerprint without depending on a hosting vendor.
 * Vercel values take precedence when present; other build systems may inject
 * BUILD_COMMIT_SHA and BUILD_ENVIRONMENT. The response intentionally exposes
 * only these two non-secret fields.
 */
export function resolveBuildIdentity(
  env: BuildIdentityEnvironment = process.env,
) {
  const commit =
    env.VERCEL_GIT_COMMIT_SHA?.trim() ||
    env.BUILD_COMMIT_SHA?.trim() ||
    "unknown";
  const environment =
    env.VERCEL_ENV?.trim() ||
    env.BUILD_ENVIRONMENT?.trim() ||
    (env.NODE_ENV === "production" ? "production" : "development");

  return { commit, environment };
}

// The route is force-static, so the identity is captured by the build and
// cannot drift between requests served by the same deployed artifact.
const buildIdentity = resolveBuildIdentity();

/**
 * Machine-readable build identity. The post-deploy guard polls this endpoint
 * until the live site reports the commit that was just pushed, which is the
 * only way to prove the production alias is serving the new code rather than
 * silently sitting on the previous deployment.
 */
export function GET() {
  return Response.json(
    buildIdentity,
    { headers: { "Cache-Control": "no-store" } },
  );
}
