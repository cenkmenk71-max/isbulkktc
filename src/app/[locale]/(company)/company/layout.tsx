import type { ReactNode } from "react";
import { WorkspaceShell } from "@/components/layout/workspace-shell";
import { requireAuthenticatedUser } from "@/server/dal/user";

export const dynamic = "force-dynamic";

export default async function EmployerWorkspaceLayout({
  children,
}: {
  children: ReactNode;
}) {
  const user = await requireAuthenticatedUser({ audience: "employer" });

  return (
    <WorkspaceShell audience="employer" displayName={user.displayName}>
      {children}
    </WorkspaceShell>
  );
}
