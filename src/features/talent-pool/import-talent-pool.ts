"use server";

import { revalidatePath } from "next/cache";
import { createSupabaseServerClient } from "@/server/db/supabase-server";
import { getCurrentUser, getPlatformAdminMfaStatus } from "@/server/dal/user";
import { getLocalePrefix } from "@/i18n/routing";
import { talentPoolEntryImportBatchSchema } from "./schemas";
import type { Json } from "@/types/database";

export type TalentPoolEntryInput = {
  full_name: string;
  email: string;
  phone?: string;
  headline?: string;
  location?: string;
  summary?: string;
  skills?: string[];
  experience?: unknown;
  education?: unknown;
  languages?: unknown;
  certifications?: unknown;
  links?: unknown;
  source?: string;
  source_ref?: string;
  is_searchable?: boolean;
};

export type ImportTalentPoolState = {
  status: "idle" | "error" | "success";
  message: string;
  count?: number;
  imported?: number;
  updated?: number;
};

export async function importTalentPool(
  _previousState: ImportTalentPoolState | null,
  formData: FormData,
): Promise<ImportTalentPoolState> {
  const user = await getCurrentUser();
  if (!user || user.status !== "active") {
    return { status: "error", message: "Oturum açmış bir kullanıcı olmalısınız." };
  }
  const mfa = await getPlatformAdminMfaStatus();
  if (!mfa.aal2) {
    return { status: "error", message: "Aday havuzuna erişmek için güncel yönetici MFA doğrulaması gereklidir." };
  }

  const rawJson = formData.get("jsonData");
  if (typeof rawJson !== "string" || !rawJson.trim()) {
    return { status: "error", message: "Lütfen içe aktarılacak JSON verilerini giriniz." };
  }

  let rawEntries: unknown;
  try {
    rawEntries = JSON.parse(rawJson);
  } catch {
    return {
      status: "error",
      message: "Geçersiz JSON formatı. Lütfen geçerli bir aday dizisi giriniz.",
    };
  }

  const parsedEntries = talentPoolEntryImportBatchSchema.safeParse(rawEntries);
  if (!parsedEntries.success) {
    const firstIssue = parsedEntries.error.issues[0];
    const location = firstIssue?.path.length
      ? ` (${firstIssue.path.join(".")})`
      : "";
    return {
      status: "error",
      message: `Aday verileri doğrulanamadı${location}: ${firstIssue?.message ?? "Geçersiz kayıt"}`,
    };
  }

  const consentConfirmed = formData.get("consentConfirmed") === "on";
  const importedEntries = parsedEntries.data.map((entry) => ({
    ...entry,
    is_searchable: consentConfirmed,
  }));

  const supabase = await createSupabaseServerClient();

  const { data: importedCount, error } = await supabase.rpc("admin_bulk_import_talent_pool", {
    _entries: importedEntries as unknown as Json,
    _consent_confirmed: consentConfirmed,
  });

  if (error) {
    return {
      status: "error",
      message: error.message || "İçe aktarma sırasında bir hata oluştu.",
    };
  }

  revalidatePath(`${getLocalePrefix(user.locale)}/admin/talent-pool`);
  const count = typeof importedCount === "number" ? importedCount : parsedEntries.data.length;
  return { status: "success", message: "İçe aktarma tamamlandı.", count };
}
