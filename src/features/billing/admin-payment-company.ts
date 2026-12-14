export type PaymentCompany = {
  name: string;
  slug: string;
  public_email: string | null;
};

export function resolvePaymentCompany(
  relation: PaymentCompany | PaymentCompany[] | null | undefined,
): PaymentCompany | null {
  return Array.isArray(relation) ? relation[0] ?? null : relation ?? null;
}
