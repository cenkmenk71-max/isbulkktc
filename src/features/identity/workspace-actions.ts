"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/server/db/supabase-server";
import { getCurrentUser } from "@/server/dal/user";
import { hasActiveCompanyOwnership } from "@/server/dal/companies";
import { getLocalePrefix } from "@/i18n/routing";

export async function activateWorkspaceAction(formData: FormData): Promise<void> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.status !== "active") {
    redirect(\`\${getLocalePrefix(user.locale)}/login?error=account\`);
  }

  const accountType = formData.get("accountType");
  if (accountType !== "candidate" && accountType !== "employer") {
    redirect(\`\${getLocalePrefix(user.locale)}/workspace?error=invalid\`);
  }

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("activate_user_account_type", {
    _account_type: accountType,
  });

  if (error) {
    console.warn("Workspace activation failed.", { code: error.code });
    redirect(\`\${getLocalePrefix(user.locale)}/workspace?error=activation\`);
  }

  revalidatePath("/workspace");
  if (accountType === "candidate") {
    revalidatePath("/profile/dashboard");
    redirect(\`\${getLocalePrefix(user.locale)}/profile/dashboard\`);
  }

  revalidatePath("/company/dashboard");
  const hasOwnedCompany = await hasActiveCompanyOwnership(user.id);
  redirect(
    hasOwnedCompany
      ? \`\${getLocalePrefix(user.locale)}/company/dashboard\`
      : \`\${getLocalePrefix(user.locale)}/company/new\`,
  );
}
