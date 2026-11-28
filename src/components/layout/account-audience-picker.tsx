import { Building2, UserRound } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";

type AccountAudienceGateProps = {
  page: "/login" | "/register";
};

/**
 * Explicit audience gate: two full cards, no pre-selected default. A visitor
 * must pick "candidate" or "employer" before the sign-in / sign-up form is
 * rendered, which prevents accidentally entering the wrong panel. The chosen
 * audience is carried as `?audience=` so the destination and OAuth flow stay
 * consistent.
 */
export async function AccountAudienceGate({
  page,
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
    <nav aria-label={copy("chooseAudience")} className="account-audience-gate">
      {options.map(({ value, icon: Icon, title, description }) => (
        <Link
          key={value}
          className="account-audience-card"
          href={`${page}?audience=${value}`}
        >
          <span className="account-audience-icon" aria-hidden="true">
            <Icon size={20} />
          </span>
          <span className="account-audience-copy">
            <strong>{title}</strong>
            <span>{description}</span>
          </span>
        </Link>
      ))}
    </nav>
  );
}
