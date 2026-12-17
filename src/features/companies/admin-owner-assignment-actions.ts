"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createSupabaseServerClient } from "@/server/db/supabase-server";
import { getCurrentUser, hasAssignedPlatformRole } from "@/server/dal/user";
import { getLocalePrefix } from "@/i18n/routing";
import {
  companyOwnerAssignmentSchema,
  type CompanyOwnerAssignmentState,
} from "./schemas";

export async function assignCompanyOwner(
  _previousState: CompanyOwnerAssignmentState,
  formData: FormData,
): Promise<CompanyOwnerAssignmentState> {
  const user = await getCurrentUser();
  if (
    !user ||
    user.status !== "active" ||
    !(await hasAssignedPlatformRole("platform_admin"))
  ) {
    return { status: "error", message: "unauthorized", queuedCount: 0 };
  }

  const parsed = companyOwnerAssignmentSchema.safeParse({
    companyId: formData.get("companyId"),
    employerEmail: formData.get("employerEmail"),
  });
  if (!parsed.success) {
    return { status: "error", message: "invalid", queuedCount: 0 };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("admin_assign_company_owner", {
    _company_id: parsed.data.companyId,
    _employer_email: parsed.data.employerEmail,
  });

  if (error) {
    if (error.code === "42501") {
      return { status: "error", message: "unauthorized", queuedCount: 0 };
    }
    if (error.code === "22023") {
      return {
        status: "error",
        message: "accountNotEligible",
        queuedCount: 0,
      };
    }
    console.error("Company owner assignment failed.", { code: error.code });
    return { status: "error", message: "failed", queuedCount: 0 };
  }

  if (!Number.isSafeInteger(data) || data < 0) {
    console.error("Company owner assignment returned an invalid queue count.");
    return { status: "error", message: "failed", queuedCount: 0 };
  }

  const localePrefix = getLocalePrefix(user.locale);
  revalidatePath(`${localePrefix}/admin/company-profiles`);
  revalidatePath(`${localePrefix}/company/dashboard`);
  return {
    status: "success",
    message: "assigned",
    queuedCount: data,
  };
}
