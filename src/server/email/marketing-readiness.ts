import { classifyResendApiKey } from "../config/resend-key";
import { resolveUnsubscribeSigningKey } from "./unsubscribe-signature";

export type MarketingEmailReadiness = {
  ready: boolean;
  checks: {
    resendApiKey: boolean;
    productionEnvironment: boolean;
    appBaseUrl: boolean;
    unsubscribeSigning: boolean;
  };
};

export function getMarketingEmailReadiness(
  env: Record<string, string | undefined>,
): MarketingEmailReadiness {
  const resendApiKey = classifyResendApiKey(env.RESEND_API_KEY) === "present";
  const productionEnvironment =
    env.NODE_ENV === "production" &&
    (env.VERCEL_ENV === undefined || env.VERCEL_ENV === "production");

  let appBaseUrl = false;
  const configuredOrigin =
    env.NEXT_PUBLIC_APP_URL?.trim() || env.APP_URL?.trim() || "";
  if (configuredOrigin) {
    try {
      const url = new URL(configuredOrigin);
      appBaseUrl =
        url.protocol === "https:" &&
        !url.username &&
        !url.password &&
        url.pathname === "/" &&
        !url.search &&
        !url.hash;
    } catch {
      appBaseUrl = false;
    }
  }

  const unsubscribeSigning = resolveUnsubscribeSigningKey(env) !== null;
  const checks = { resendApiKey, productionEnvironment, appBaseUrl, unsubscribeSigning };
  return { checks, ready: Object.values(checks).every(Boolean) };
}
