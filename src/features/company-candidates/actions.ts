"use server";

import { createSupabaseServerClient } from "@/server/db/supabase-server";
import { getCurrentUser } from "@/server/dal/user";
import { z } from "zod";

const uuidSchema = z.string().uuid();

export type TalentPoolContactState = {
  status: "idle" | "error" | "success";
  message: "idle" | "contactFailed" | "contactUnavailable";
  email?: string | null;
  phone?: string | null;
};

export async function revealTalentPoolCandidateContact(
  _previousState: TalentPoolContactState | null,
  formData: FormData,
): Promise<TalentPoolContactState> {
  const user = await getCurrentUser();
  if (!user || user.status !== "active") {
    return { status: "error", message: "contactUnavailable" };
  }

  const companyId = formData.get("companyId");
  const candidateId = formData.get("candidateId");
  const candidateType = formData.get("candidateType");

  if (
    typeof companyId !== "string" ||
    !uuidSchema.safeParse(companyId).success ||
    typeof candidateId !== "string" ||
    !uuidSchema.safeParse(candidateId).success ||
    (candidateType !== "member" && candidateType !== "external")
  ) {
    return { status: "error", message: "contactFailed" };
  }

  const supabase = await createSupabaseServerClient();
  const result = candidateType === "member"
    ? await supabase.rpc("get_candidate_contact", {
        _company_id: companyId,
        _user_id: candidateId,
      })
    : await supabase.rpc("get_external_candidate_contact", {
        _company_id: companyId,
        _entry_id: candidateId,
      });

  if (result.error) {
    return {
      status: "error",
      message: result.error.code === "42501" ? "contactUnavailable" : "contactFailed",
    };
  }

  const contact = result.data?.[0];
  if (!contact || (!contact.email && !contact.phone)) {
    return { status: "error", message: "contactUnavailable" };
  }

  return {
    status: "success",
    message: "idle",
    email: contact.email,
    phone: contact.phone,
  };
}
