"use server";

import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { z } from "zod";
import { buildPackageInquiryMessage } from "@/components/packages/package-inquiry";
import { packagePricingDefaults } from "@/components/packages/package-pricing";
import { getPackageByCode } from "@/server/dal/admin-packages";
import { getManagedPlanOverrides } from "@/server/dal/content";
import { getCurrentUser } from "@/server/dal/user";
import { createSupabaseServerClient } from "@/server/db/supabase-server";
import { getSupportMailto, getWhatsAppUrl } from "@/lib/social-links";
import { isAppLocale } from "@/i18n/routing";

const requestSchema = z.object({
  packageCode: z.enum(["tek-ilan", "buyume", "profesyonel"]),
  durationDays: z.coerce.number().int().refine(
    (value) => value === 1 || value === 7 || value === 30,
  ),
  channel: z.enum(["whatsapp", "email"]),
  locale: z.string(),
});

async function contactTeam(input: {
  locale: string;
  channel: "whatsapp" | "email";
  packageCode: keyof typeof packagePricingDefaults;
  durationDays: 1 | 7 | 30;
  companyName?: string | null;
  requestReference?: string;
  price?: number;
}): Promise<never> {
  const locale = isAppLocale(input.locale) ? input.locale : "tr";
  const copy = await getTranslations({
    locale,
    namespace: "PackagesPage.showcase.pricing",
  });
  const cards = await getTranslations({
    locale,
    namespace: "PackagesPage.showcase.cards",
  });
  const defaults = packagePricingDefaults[input.packageCode];
  const price = input.price ?? defaults.prices?.[input.durationDays] ?? 0;
  const message = buildPackageInquiryMessage({
    template: copy("inquiryBody"),
    locale,
    packageName: input.packageCode === "tek-ilan"
      ? cards("singleListing.title")
      : input.packageCode === "buyume"
        ? cards("growth.title")
        : cards("professional.title"),
    companyName: input.companyName ?? "",
    durationDays: input.durationDays,
    price: price > 0
      ? new Intl.NumberFormat(locale, {
          style: "currency",
          currency: "TRY",
          maximumFractionDigits: 0,
        }).format(price)
      : copy("customPrice"),
    requestReference: input.requestReference ?? copy("requestReferencePending"),
    customDuration: copy("customDuration"),
    customPrice: copy("customPrice"),
  });
  const subject = copy("inquirySubject");
  return redirect(
    input.channel === "whatsapp"
      ? `${getWhatsAppUrl()}?text=${encodeURIComponent(message)}`
      : getSupportMailto(subject, message),
  );
}

/**
 * The contact hand-off remains WhatsApp/email only. For a signed-in member of a
 * verified company, create a durable payment request first; the message then
 * includes its reference. No bank instructions or payment are exposed on-site.
 */
export async function createPackagePaymentRequestAction(
  formData: FormData,
): Promise<void> {
  const parsed = requestSchema.safeParse({
    packageCode: formData.get("packageCode"),
    durationDays: formData.get("durationDays"),
    channel: formData.get("channel"),
    locale: formData.get("locale"),
  });

  if (!parsed.success) {
    redirect("/packages");
  }

  const { packageCode, durationDays, channel } = parsed.data;
  const locale = isAppLocale(parsed.data.locale) ? parsed.data.locale : "tr";
  const user = await getCurrentUser();

  if (!user || user.status !== "active") {
    return contactTeam({ locale, channel, packageCode, durationDays });
  }

  const supabase = await createSupabaseServerClient();
  const { data: memberships, error: membershipError } = await supabase
    .from("company_members")
    .select("company_id")
    .eq("user_id", user.id)
    .eq("status", "active")
    .in("membership_role", ["owner", "recruiter", "billing"])
    .limit(10);

  if (membershipError) {
    console.error("Package request company lookup failed.", {
      code: membershipError.code,
    });
    return contactTeam({ locale, channel, packageCode, durationDays });
  }

  const companyIds = (memberships ?? []).map((membership) => membership.company_id);
  const { data: verifiedCompanies, error: companyLookupError } = companyIds.length
    ? await supabase
        .from("companies")
        .select("id, name, verification_status")
        .in("id", companyIds)
        .eq("verification_status", "verified")
    : { data: [], error: null };

  if (companyLookupError) {
    console.error("Verified company lookup for package request failed.", {
      code: companyLookupError.code,
    });
    return contactTeam({ locale, channel, packageCode, durationDays });
  }

  const verifiedCompanyRows = verifiedCompanies ?? [];
  const company = verifiedCompanyRows[0];
  if (verifiedCompanyRows.length !== 1 || !company) {
    return contactTeam({
      locale,
      channel,
      packageCode,
      durationDays,
      companyName: verifiedCompanyRows.length ? null : undefined,
    });
  }

  let operationalPackage: Awaited<ReturnType<typeof getPackageByCode>> = null;
  try {
    operationalPackage = await getPackageByCode(packageCode);
  } catch (error) {
    console.error("Operational package lookup failed for package request.", {
      error: error instanceof Error ? error.name : "unknown_error",
    });
    return contactTeam({
      locale,
      channel,
      packageCode,
      durationDays,
      companyName: company.name,
    });
  }

  if (!operationalPackage || !operationalPackage.is_active) {
    return contactTeam({
      locale,
      channel,
      packageCode,
      durationDays,
      companyName: company.name,
    });
  }

  const overrides = await getManagedPlanOverrides();
  const override = overrides.get(packageCode);
  const defaults = packagePricingDefaults[packageCode];
  const selectedPrice = override
    ? override.prices?.[durationDays] ?? null
    : defaults.prices?.[durationDays] ?? null;
  const selectedListingCount = override
    ? override.listingCount
    : defaults.listingCount;

  // If the operator has not aligned the internal entitlement package with the
  // public plan, fail closed and let the team handle the inquiry manually.
  if (
    selectedPrice === null ||
    selectedPrice <= 0 ||
    selectedListingCount === null ||
    selectedListingCount !== operationalPackage.max_active_jobs
  ) {
    return contactTeam({
      locale,
      channel,
      packageCode,
      durationDays,
      companyName: company.name,
      price: selectedPrice ?? undefined,
    });
  }

  const { data: confirmationId, error: requestError } = await supabase.rpc(
    "create_payment_confirmation",
    {
      _company_id: company.id,
      _package_id: operationalPackage.id,
      _duration_days: durationDays,
    },
  );

  if (requestError || !confirmationId) {
    console.error("Package payment request could not be recorded.", {
      code: requestError?.code ?? "NO_ID",
    });
    return contactTeam({
      locale,
      channel,
      packageCode,
      durationDays,
      companyName: company.name,
      price: selectedPrice ?? undefined,
    });
  }

  const { data: confirmation, error: confirmationLookupError } = await supabase
    .from("payment_confirmations")
    .select("request_reference, amount, package_name_snapshot")
    .eq("id", confirmationId)
    .maybeSingle();

  if (confirmationLookupError || !confirmation) {
    console.error("Created package request could not be reloaded.", {
      code: confirmationLookupError?.code ?? "NOT_FOUND",
    });
    return contactTeam({
      locale,
      channel,
      packageCode,
      durationDays,
      companyName: company.name,
      price: selectedPrice ?? undefined,
    });
  }

  return contactTeam({
    locale,
    channel,
    packageCode,
    durationDays,
    companyName: company.name,
    requestReference: confirmation.request_reference,
    price: confirmation.amount,
  });
}
