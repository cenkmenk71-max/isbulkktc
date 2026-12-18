export function toWhatsAppPhoneDigits(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;

  let digits = trimmed.replace(/\D/g, "");
  if (!digits) return null;

  const explicitInternational = trimmed.startsWith("+") || digits.startsWith("00");
  if (digits.startsWith("00")) {
    digits = digits.slice(2);
  } else if (trimmed.startsWith("+")) {
    // An explicit international prefix is already authoritative.
  } else if (digits.startsWith("0") && digits.length >= 9 && digits.length <= 11) {
    // KKTC/Türkiye national format, including fixed-line area codes.
    digits = `90${digits.slice(1)}`;
  } else if (digits.length === 10 && digits.startsWith("5")) {
    // Turkish mobile number without its national trunk prefix.
    digits = `90${digits}`;
  } else if (!explicitInternational && digits.length < 11) {
    // Ambiguous short local numbers must not be sent to a guessed country.
    return null;
  }

  return /^[1-9][0-9]{7,14}$/.test(digits) ? digits : null;
}

export function buildWhatsAppChatUrl(
  phone: string,
  message: string,
): string | null {
  const digits = toWhatsAppPhoneDigits(phone);
  if (!digits) return null;

  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}
