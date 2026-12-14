"use client";

import { useActionState } from "react";
import { useTranslations } from "next-intl";
import { Mail, Phone, UserRoundSearch } from "lucide-react";
import {
  revealTalentPoolCandidateContact,
  type TalentPoolContactState,
} from "./actions";

const initialState: TalentPoolContactState = {
  status: "idle",
  message: "contactFailed",
};

export function CandidateContactReveal({
  companyId,
  candidateId,
  candidateType,
}: {
  companyId: string;
  candidateId: string;
  candidateType: "member" | "external";
}) {
  const copy = useTranslations("CompanyCandidates");
  const [state, action, pending] = useActionState(
    revealTalentPoolCandidateContact,
    initialState,
  );

  return (
    <section className="company-candidate-contact">
      <form action={action}>
        <input type="hidden" name="companyId" value={companyId} />
        <input type="hidden" name="candidateId" value={candidateId} />
        <input type="hidden" name="candidateType" value={candidateType} />
        <button type="submit" className="button button-outline" disabled={pending}>
          <UserRoundSearch size={16} aria-hidden="true" />
          {pending ? copy("loading") : copy("contactButton")}
        </button>
      </form>
      {state.status === "success" ? (
        <dl className="company-candidate-contact-details" aria-live="polite">
          {state.email ? (
            <div>
              <dt><Mail size={14} aria-hidden="true" />{copy("email")}</dt>
              <dd><a href={"mailto:" + state.email}>{state.email}</a></dd>
            </div>
          ) : null}
          {state.phone ? (
            <div>
              <dt><Phone size={14} aria-hidden="true" />{copy("phone")}</dt>
              <dd><a href={"tel:" + state.phone}>{state.phone}</a></dd>
            </div>
          ) : null}
          <p>{copy("contactDetails")}</p>
        </dl>
      ) : null}
      {state.status === "error" ? (
        <p className="company-candidate-contact-error" role="alert">
          {copy(state.message)}
        </p>
      ) : null}
    </section>
  );
}
