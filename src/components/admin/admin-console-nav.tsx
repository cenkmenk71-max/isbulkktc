"use client";

import { ArrowLeft } from "lucide-react";
import { Link, usePathname } from "@/i18n/navigation";
import { useTranslations } from "next-intl";

type AdminConsoleLabelKey =
  | "companyManagement"
  | "talentPool"
  | "jobModeration"
  | "jobPackages"
  | "pendingPayments"
  | "bankTransfers"
  | "paymentInstructions"
  | "contentManagement"
  | "outreachEmails";

type AdminConsoleTab = {
  href: string;
  labelKey: AdminConsoleLabelKey;
};

const TABS = [
  { href: "/admin/company-profiles", labelKey: "companyManagement" },
  { href: "/admin/talent-pool", labelKey: "talentPool" },
  { href: "/admin/jobs", labelKey: "jobModeration" },
  { href: "/admin/packages", labelKey: "jobPackages" },
  { href: "/admin/payments/pending", labelKey: "pendingPayments" },
  { href: "/admin/payments/bank-transfers", labelKey: "bankTransfers" },
  { href: "/admin/payments/instructions", labelKey: "paymentInstructions" },
  { href: "/admin/content", labelKey: "contentManagement" },
  { href: "/admin/outreach", labelKey: "outreachEmails" },
] as const satisfies readonly AdminConsoleTab[];

export function AdminConsoleNav() {
  const t = useTranslations("AdminConsole");
  const pathname = usePathname();

  return (
    <nav aria-label={t("ariaLabel")} className="admin-console-nav">
      <div className="admin-console-nav-inner">
        <ul className="admin-console-nav-list">
          {TABS.map((tab) => {
            const isActive =
              pathname === tab.href || pathname.startsWith(`${tab.href}/`);
            return (
              <li key={tab.href} className="admin-console-nav-item">
                <Link
                  href={tab.href}
                  className={`admin-console-nav-link${isActive ? " admin-console-nav-link--active" : ""}`}
                  aria-current={isActive ? "page" : undefined}
                >
                  {t(tab.labelKey)}
                </Link>
              </li>
            );
          })}
        </ul>
        <Link href="/" className="admin-console-nav-return button button-outline">
          <ArrowLeft
            aria-hidden="true"
            className="admin-console-nav-return-icon"
            size={15}
          />
          {t("returnToSite")}
        </Link>
      </div>
    </nav>
  );
}
