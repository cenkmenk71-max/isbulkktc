export type AdminApplicationDeliveryRecipientInput = {
  recipientEmail: string;
  recipientWhatsappPhone: string;
  whatsappOptIn: boolean;
  whatsappProviderReady: boolean;
};

export type AdminApplicationDeliveryRecipientResult =
  | {
      ok: true;
      recipientEmail: string | null;
      recipientWhatsappPhone: string | null;
      whatsappUnavailable: boolean;
    }
  | {
      ok: false;
      reason: "invalid" | "whatsappUnavailable";
    };

function normalizeWhatsAppPhone(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;

  const digits = trimmed.replace(/\\D/g, "");
  if (!digits) return null;

  let normalized: string;
  if (trimmed.startsWith("+")) {
    normalized = `+${digits}`;
  } else if (digits.startsWith("00") && digits.length > 9) {
    normalized = `+${digits.slice(2)}`;
  } else if (digits.length === 12 && digits.startsWith("90")) {
    normalized = `+${digits}`;
  } else if (digits.length === 11 && digits.startsWith("0")) {
    normalized = `+90${digits.slice(1)}`;
  } else if (digits.length === 10 && digits.startsWith("5")) {
    normalized = `+90${digits}`;
  } else {
    return null;
  }

  return /^\\+[1-9][0-9]{7,14}$/.test(normalized) ? normalized : null;
}

/**
 * A phone copied from a listing is only a WhatsApp destination after the admin
 * explicitly confirms opt-in. In particular, an unchecked, prefilled phone
 * must not block saving a valid e-mail recipient when Meta is not configured.
 * When WhatsApp is requested but unavailable, retain the e-mail lane and leave
 * the WhatsApp destination unset; phone-only jobs fail closed until Meta is
 * configured.
 */
export function resolveAdminApplicationDeliveryRecipients(
  input: AdminApplicationDeliveryRecipientInput,
): AdminApplicationDeliveryRecipientResult {
  const recipientEmail = input.recipientEmail.trim().toLowerCase() || null;
  const hasPhoneInput = input.recipientWhatsappPhone.trim().length > 0;
  const whatsappRequested = hasPhoneInput && input.whatsappOptIn;

  if (whatsappRequested) {
    const recipientWhatsappPhone = normalizeWhatsAppPhone(
      input.recipientWhatsappPhone,
    );
    if (!recipientWhatsappPhone) {
      return { ok: false, reason: "invalid" };
    }

    if (!input.whatsappProviderReady) {
      return recipientEmail
        ? {
            ok: true,
            recipientEmail,
            recipientWhatsappPhone: null,
            whatsappUnavailable: true,
          }
        : { ok: false, reason: "whatsappUnavailable" };
    }

    return {
      ok: true,
      recipientEmail,
      recipientWhatsappPhone,
      whatsappUnavailable: false,
    };
  }

  if (!recipientEmail) {
    return { ok: false, reason: "invalid" };
  }

  return {
    ok: true,
    recipientEmail,
    recipientWhatsappPhone: null,
    whatsappUnavailable: false,
  };
}
