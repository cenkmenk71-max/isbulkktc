"use client";

import { Link, usePathname } from "@/i18n/navigation";

export type WorkspaceNavigationItem = {
  href: string;
  label: string;
};

export function WorkspaceShellNav({
  items,
  label,
}: {
  items: WorkspaceNavigationItem[];
  label: string;
}) {
  const pathname = usePathname();

  return (
    <nav className="workspace-shell-nav" aria-label={label}>
      {items.map((item) => {
        const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
        return (
          <Link key={item.href} href={item.href} aria-current={active ? "page" : undefined}>
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
