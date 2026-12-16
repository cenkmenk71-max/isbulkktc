"use client";

import { useActionState, useId, useState } from "react";
import { useTranslations } from "next-intl";
import { createCompany } from "./actions";
import { slugifyCompanyName } from "./company-slug";

const initialState = { status: "idle" as const, message: "idle" as const };

export function CreateCompanyForm() {
  const copy = useTranslations("CompanyRegistration");
  const [state, action, pending] = useActionState(createCompany, initialState);
  const [name, setName] = useState("");
  const nameId = useId();
  const generatedSlug =
    name.trim().length >= 2 ? slugifyCompanyName(name) : null;

  return (
    <form className="editorial-form" action={action}>
      <label htmlFor={nameId}>
        {copy("nameLabel")}
        <input
          autoComplete="organization"
          id={nameId}
          maxLength={120}
          minLength={2}
          name="name"
          onChange={(event) => setName(event.currentTarget.value)}
          placeholder={copy("namePlaceholder")}
          required
          value={name}
        />
        <small>{copy("slugHint")}</small>
      </label>
      <p className="editorial-form-note">
        {copy("slugPurpose")}
        {generatedSlug ? (
          <>
            {" "}
            {copy("slugPreviewLabel")} <code>{generatedSlug}</code>
          </>
        ) : null}
      </p>
      <button
        className="button button-dark editorial-submit"
        disabled={pending}
        type="submit"
      >
        {pending ? copy("saving") : copy("submit")}
      </button>
      <p
        aria-live="polite"
        className="editorial-form-message"
        data-status={state.status}
        role={state.status === "error" ? "alert" : "status"}
      >
        {state.message === "idle" ? "" : copy(`messages.${state.message}`)}
      </p>
    </form>
  );
}
