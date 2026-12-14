/**
 * Builds the localized message opened in WhatsApp or the user's e-mail app.
 * A request reference is included only when a verified-company request was
 * recorded successfully on the server.
 */
export type PackageInquiryMessageOptions = {
  template: string;
  locale: string;
  packageName: string;
  companyName?: string;
  durationDays?: number;
  price?: string;
  requestReference?: string;
  customDuration: string;
  customPrice: string;
};

export function buildPackageInquiryMessage({
  template,
  locale,
  packageName,
  companyName,
  durationDays,
  price,
  requestReference,
  customDuration,
  customPrice,
}: PackageInquiryMessageOptions): string {
  const hasFixedDuration =
    typeof durationDays === "number" &&
    Number.isSafeInteger(durationDays) &&
    durationDays > 0;

  const duration = hasFixedDuration
    ? new Intl.NumberFormat(locale, {
        style: "unit",
        unit: "day",
        unitDisplay: "long",
      }).format(durationDays)
    : customDuration;

  return template
    .replaceAll("%PACKAGE%", packageName.trim())
    .replaceAll("%COMPANY%", companyName?.trim() || "")
    .replaceAll("%DURATION%", duration)
    .replaceAll("%PRICE%", price?.trim() || customPrice)
    .replaceAll("%REFERENCE%", requestReference?.trim() || "—");
}
