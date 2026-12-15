import { getTranslations } from "next-intl/server";
import { CreateCompanyForm } from "@/features/companies/create-company-form";
import { requireAuthenticatedUser } from "@/server/dal/user";
import { hasActiveCompanyOwnership } from "@/server/dal/companies";
import { EditorialFormPage } from "@/components/layout/editorial-form-page";
import { noIndexMetadata } from "@/lib/seo";

export const dynamic = "force-dynamic";
export const metadata = noIndexMetadata;

export default async function NewCompanyPage() {
  const [user, copy] = await Promise.all([
    requireAuthenticatedUser({ audience: "employer" }),
    getTranslations("CompanyRegistration"),
  ]);
  if (await hasActiveCompanyOwnership(user.id)) {
    return redirectLocalized("/company/dashboard");
  }

  return (
    <EditorialFormPage
      backHref="/profile/dashboard"
      backLabel={copy("back")}
      description={copy("description")}
      eyebrow={copy("eyebrow", { name: user.displayName })}
      sceneMediaLabel={copy("sceneMediaLabel")}
      sceneVideoUnavailable={copy("sceneVideoUnavailable")}
      storyBody={copy("storyBody")}
      storyEyebrow={copy("storyEyebrow")}
      storyTitle={copy("storyTitle")}
      title={copy("title")}
      variant="company"
    >
      <CreateCompanyForm />
    </EditorialFormPage>
  );
}
