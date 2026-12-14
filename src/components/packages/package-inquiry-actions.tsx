"use client";

import { useState } from "react";
import { useFormStatus } from "react-dom";
import { useLocale, useTranslations } from "next-intl";
import { createPackagePaymentRequestAction } from "@/features/billing/package-request-action-proxy";
import type { ListingDuration } from "@/experience/scenes/vend-pricing/lib/plans";

function PackageRequestButtons({
  variant,
  whatsappLabel,
  emailLabel,
}: {
  variant: "catalog" | "panel";
  whatsappLabel: string;
  emailLabel: string;
}) {
  const { pending } = useFormStatus();

  return (
    <div
      className={
        variant === "panel"
          ? "vend-panel-contact-actions"
          : "package-catalog-contact-actions"
      }
    >
      <button
        className={
          variant === "panel"
            ? "vend-panel-link vend-panel-whatsapp"
            : "package-buy-button whatsapp-buy-button pulse-buy-button"
        }
        disabled={pending}
        name="channel"
        type="submit"
        value="whatsapp"
      >
        <span>{whatsappLabel}</span>
      </button>
      <button
        className={
          variant === "panel"
            ? "vend-panel-link vend-panel-email"
            : "package-buy-button email-buy-button pulse-buy-button"
        }
        disabled={pending}
        name="channel"
        type="submit"
        value="email"
      >
        <span>{emailLabel}</span>
      </button>
    </div>
  );
}

type Props = {
  packageCode: string;
  prices: Record<ListingDuration, number>;
  durationDays?: ListingDuration;
  variant?: "catalog" | "panel";
};

export function PackageInquiryActions({
  packageCode,
  prices,
  durationDays,
  variant = "catalog",
}: Props) {
  const copy = useTranslations("PackagesPage.showcase.pricing");
  const locale = useLocale();
  const [selectedDuration, setSelectedDuration] = useState<ListingDuration>(
    durationDays ?? 30,
  );
  const durationCopy = {
    1: copy("oneDay"),
    7: copy("sevenDays"),
    30: copy("thirtyDays"),
  } satisfies Record<ListingDuration, string>;
  const effectiveDuration =
    variant === "panel" && durationDays ? durationDays : selectedDuration;
  const formattedPrice = (value: number) =>
    new Intl.NumberFormat(locale, {
      style: "currency",
      currency: "TRY",
      maximumFractionDigits: 0,
    }).format(value);

  return (
    <form
      action={createPackagePaymentRequestAction}
      className={
        variant === "panel"
          ? "vend-panel-package-request"
          : "package-catalog-purchase-form"
      }
    >
      <input name="packageCode" type="hidden" value={packageCode} />
      <input name="durationDays" type="hidden" value={effectiveDuration} />
      <input name="locale" type="hidden" value={locale} />

      {variant === "catalog" ? (
        <label className="package-request-duration">
          <span>{copy("durationLabel")}</span>
          <select
            value={selectedDuration}
            onChange={(event) =>
              setSelectedDuration(Number(event.target.value) as ListingDuration)
            }
          >
            {([1, 7, 30] as const).map((days) => (
              <option key={days} value={days}>
                {durationCopy[days]} · {formattedPrice(prices[days])}
              </option>
            ))}
          </select>
        </label>
      ) : null}

      <PackageRequestButtons
        variant={variant}
        whatsappLabel={copy("whatsappAction")}
        emailLabel={copy("emailAction")}
      />
    </form>
  );
}
