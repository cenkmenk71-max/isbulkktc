"use client";

import { useActionState } from "react";
import { MessageCircle, ArrowUpRight } from "lucide-react";
import { useTranslations } from "next-intl";
import { prepareWhatsAppApplicationHandoff } from "@/features/jobs/actions";
import type { WhatsAppApplicationHandoffState } from "@/features/jobs/schemas";

const initialState: WhatsAppApplicationHandoffState = { status: "idle" };

export function WhatsAppApplicationHandoffButton({
  applicationId,
}: {
  applicationId: string;
}) {
  const copy = useTranslations("CandidateDashboard");
  const [state, action, pending] = useActionState(
    prepareWhatsAppApplicationHandoff,
    initialState,
  );

  return (
    <div className="candidate-whatsapp-handoff">
      {state.status === "success" && state.url ? (
        <a
          className="button button-outline"
          href={state.url}
          target="_blank"
          rel="noopener noreferrer"
        >
          <MessageCircle size={15} aria-hidden="true" />
          {copy("applicationWhatsappHandoffOpen")}
          <ArrowUpRight size={14} aria-hidden="true" />
        </a>
      ) : (
        <form action={action}>
          <input type="hidden" name="applicationId" value={applicationId} />
          <button className="button button-outline" type="submit" disabled={pending}>
            <MessageCircle size={15} aria-hidden="true" />
            {pending
              ? copy("applicationWhatsappHandoffPreparing")
              : copy("applicationWhatsappHandoffPrepare")}
          </button>
        </form>
      )}
      {state.status === "error" ? (
        <p role="alert">{copy("applicationWhatsappHandoffUnavailable")}</p>
      ) : null}
      {state.status === "success" ? (
        <p role="status">{copy("applicationWhatsappHandoffInstructions")}</p>
      ) : null}
    </div>
  );
}
