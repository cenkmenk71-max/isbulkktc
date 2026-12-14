import "server-only";

import {
  EMAIL_LOCALES,
  type EmailLocale,
} from "../../../supabase/functions/_shared/email-copy.ts";
import { renderMarketingEmail } from "../../../supabase/functions/_shared/email-render.ts";

/**
 * Renders the real acquisition email template for the admin-only preview.
 * It never sends mail. The deliberately non-signed unsubscribe URL is only
 * rendered inside the sandboxed preview iframe and must not be used by a send.
 */
export function getAdminMarketingPreviewHtml(): Record<EmailLocale, string> {
  const previewUrl = "https://isbulkktc.com/api/email/unsubscribe?preview=admin-console";

  return Object.fromEntries(
    EMAIL_LOCALES.map((locale) => [
      locale,
      renderMarketingEmail({
        locale,
        siteUrl: new URL(locale === "tr" ? "/" : `/${locale}/`, "https://isbulkktc.com").toString(),
        unsubscribeUrl: previewUrl,
      }).html,
    ]),
  ) as Record<EmailLocale, string>;
}
