"use client";

import { useLocale, useTranslations } from "next-intl";
import { getSupportMailto } from "@/lib/social-links";
import { buildPackageInquiryMessage } from "@/components/packages/package-inquiry";

interface EmailButtonProps {
  packageName: string;
  duration?: number;
  price?: string;
}

export function EmailButton({ packageName, duration, price }: EmailButtonProps) {
  const t = useTranslations("PackagesPage.showcase.pricing");
  const locale = useLocale();
  const body = buildPackageInquiryMessage({
    template: t("inquiryBody"),
    locale,
    packageName,
    durationDays: duration,
    price,
    customDuration: t("customDuration"),
    customPrice: t("customPrice"),
  });
  const href = getSupportMailto(t("inquirySubject"), body);

  return (
    <a
      className="package-buy-button email-buy-button pulse-buy-button"
      href={href}
      aria-label={t("emailAction")}
    >
      <svg
        className="button-icon"
        width="20"
        height="20"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z" />
        <polyline points="22,6 12,13 2,6" />
      </svg>
      <span>{t("emailAction")}</span>
    </a>
  );
}
