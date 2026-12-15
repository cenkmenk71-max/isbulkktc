import type { ReactNode } from "react";
import { WorkspaceShell } from "@/components/layout/workspace-shell";
import { requireAuthenticatedUser } from "@/server/dal/user";

export const dynamic = "force-dynamic";

export default async function CandidateWorkspaceLayout({
  children,
}: {
  children: ReactNode;
}) {
  const user = await requireAuthenticatedUser({ audience: "candidate" });

  return (
    <WorkspaceShell audience="candidate" displayName={user.displayName}>
      {children}
    </WorkspaceShell>
  );
}
