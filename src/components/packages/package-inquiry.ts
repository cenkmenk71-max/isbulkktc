/**
 * Builds the localized inquiry body shared by the package-card contact actions.
 *
 * Duration is formatted as a locale-aware unit so the message remains natural
 * in languages with different word order and plural rules.
 */
export type PackageInquiryMessageOptions = {
  template: string;
  locale: string;
  packageName: string;
  durationDays?: number;
  price?: string;
  customDuration: string;
  customPrice: string;
};

export function buildPackageInquiryMessage({
  template,
  locale,
  packageName,
  durationDays,
  price,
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
    .replaceAll("%DURATION%", duration)
    .replaceAll("%PRICE%", price?.trim() || customPrice);
}
