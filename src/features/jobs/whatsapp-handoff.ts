export function buildWhatsAppApplicationHandoffUrl({
  phone,
  companyName,
  jobTitle,
  signedResumeUrl,
  applicationId,
}: {
  phone: string;
  companyName: string;
  jobTitle: string;
  signedResumeUrl: string;
  applicationId: string;
}): string | null {
  const recipient = phone.replace(/\D/g, "");
  if (!/^[1-9]\d{7,14}$/.test(recipient)) return null;

  let safeResumeUrl: URL;
  try {
    safeResumeUrl = new URL(signedResumeUrl);
  } catch {
    return null;
  }
  if (safeResumeUrl.protocol !== "https:") return null;

  const cleanCompany = companyName.replace(/[\r\n\t]+/g, " ").trim().slice(0, 120);
  const cleanTitle = jobTitle.replace(/[\r\n\t]+/g, " ").trim().slice(0, 140);
  if (!cleanCompany || !cleanTitle || !applicationId) return null;

  const message = [
    `Merhaba ${cleanCompany},`,
    `isbulKKTC üzerinden "${cleanTitle}" ilanınıza başvurdum.`,
    `CV dosyamı bu güvenli bağlantıdan indirebilirsiniz: ${safeResumeUrl.toString()}`,
    `Başvuru numarası: ${applicationId}`,
  ].join("\n");

  return `https://wa.me/${recipient}?text=${encodeURIComponent(message)}`;
}
