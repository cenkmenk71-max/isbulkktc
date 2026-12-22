export function normalizeWhatsAppApplicationPhone(value: string | null | undefined): string | null {
  const trimmed = value?.trim() ?? "";
  if (!trimmed) return null;

  const digits = trimmed.replace(/\D/g, "");
  let normalized: string;

  if (trimmed.startsWith("+")) {
    normalized = digits;
  } else if (trimmed.startsWith("00") && digits.length > 9) {
    normalized = digits.slice(2);
  } else if (digits.length === 12 && digits.startsWith("90")) {
    normalized = digits;
  } else if (digits.length === 11 && digits.startsWith("0")) {
    normalized = `90${digits.slice(1)}`;
  } else if (digits.length === 10) {
    // The marketplace is KKTC-focused; local 10-digit numbers use country code +90.
    normalized = `90${digits}`;
  } else {
    return null;
  }

  return /^[1-9][0-9]{7,14}$/.test(normalized) && !/^[1-9]0+$/.test(normalized)
    ? normalized
    : null;
}

export function buildWhatsAppApplicationUrl(
  phone: string | null | undefined,
  jobTitle: string,
): string | null {
  const recipient = normalizeWhatsAppApplicationPhone(phone);
  if (!recipient) return null;

  const safeTitle = jobTitle.trim().slice(0, 180);
  const message = `Merhaba, İşBul KKTC'de yayınlanan "${safeTitle}" pozisyonuna başvurumu tamamladım. CV dosyamı bu sohbete ekleyerek iletiyorum.`;
  return `https://wa.me/${recipient}?text=${encodeURIComponent(message)}`;
}
