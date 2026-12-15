import { Building2, UserRound } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";

type AccountAudienceGateProps = {
  page: "/login" | "/register";
  currentAudience?: "candidate" | "employer";
};

/**
 * Prominent audience picker: two side-by-side role cards rendered above the
 * sign-in / sign-up form. Clicking a card navigates to the same page with
 * `?audience=candidate` or `?audience=employer`, which sets the form audience
 * and the post-sign-in redirect destination. The card matching the current
 * audience carries `aria-current="page"`.
 */
export async function AccountAudienceGate({
  page,
  currentAudience,
}: AccountAudienceGateProps) {
  const copy = await getTranslations("AccountAudience");
  const options = [
    {
      value: "candidate" as const,
      icon: UserRound,
      title: copy("candidate.title"),
      description: copy("candidate.description"),
    },
    {
      value: "employer" as const,
      icon: Building2,
      title: copy("employer.title"),
      description: copy("employer.description"),
    },
  ];

  return (
    <nav aria-label={copy("chooseAudience")} className="account-audience-picker">
      {options.map(({ value, icon: Icon, title, description }) => {
        const isCurrent = currentAudience === value;
        return (
          <Link
            key={value}
            className="account-audience-option"
            aria-current={isCurrent ? "page" : undefined}
            href={value === "candidate" ? (page === "/login" ? "/candidate/login" : "/candidate/register") : (page === "/login" ? "/employer/login" : "/employer/register")}
          >
            <span className="account-audience-icon" aria-hidden="true">
              <Icon size={20} />
            </span>
            <span className="account-audience-copy">
              <strong>{title}</strong>
              <span>{description}</span>
            </span>
          </Link>
        );
      })}
    </nav>
  );
}
