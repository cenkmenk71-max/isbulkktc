"use client";

import { Eye, EyeOff, LogIn, Send } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useRef, useState } from "react";
import { Link } from "@/i18n/navigation";
import { resendConfirmation, signIn } from "./actions";
import { CaptchaNotice, TurnstileField } from "./turnstile-field";
import { useCaptchaAction } from "./use-captcha-action";
import { OAuthProviderForm } from "./oauth-provider-form";
import type {
  AccountAudience,
  OAuthProvider,
  SignInFormState,
} from "./schemas";

const initialState: SignInFormState = { status: "idle", message: "idle" };

/**
 * Recovery affordance for the `email_not_confirmed` branch. Resending is
 * itself a server action so the address travels back to the server in a
 * signed-in-the-form flow rather than being persisted on the client. The
 * audience travels with it so the fresh confirmation link lands the employer on
 * the company dashboard, not the candidate one.
 */
function ResendConfirmationForm({
  email,
  audience,
}: {
  email: string;
  audience: AccountAudience;
}) {
  const copy = useTranslations("AuthForms");
  const locale = useLocale();
  const formRef = useRef<HTMLFormElement>(null);
  const { state, action, pending, resetSignal, captchaBlocked } =
    useCaptchaAction(resendConfirmation, initialState, formRef);

  return (
    <form ref={formRef} action={action} className="editorial-form-resend">
      <input name="email" type="hidden" value={email} />
      <input name="audience" type="hidden" value={audience} />
      <input name="locale" type="hidden" value={locale} />
      <TurnstileField resetSignal={resetSignal} />
      <button
        className="button button-outline"
        disabled={pending}
        type="submit"
      >
        <Send size={17} aria-hidden="true" />
        {pending ? copy("resendingVerification") : copy("resendVerification")}
      </button>
      {captchaBlocked ? (
        <CaptchaNotice />
      ) : (
        state.message !== "idle" && (
          <p
            aria-live="polite"
            className="editorial-form-message"
            data-status={state.status}
            role={state.status === "error" ? "alert" : "status"}
          >
            {copy(`messages.${state.message}`)}
          </p>
        )
      )}
    </form>
  );
}

export function SignInForm({
  audience,
  providers,
}: {
  audience: AccountAudience;
  providers: OAuthProvider[];
}) {
  const copy = useTranslations("AuthForms");
  const locale = useLocale();
  const formRef = useRef<HTMLFormElement>(null);
  const { state, action, pending, resetSignal, captchaBlocked } =
    useCaptchaAction(signIn, initialState, formRef);
  const [passwordVisible, setPasswordVisible] = useState(false);

  return (
    <>
      <OAuthProviderForm
        audience={audience}
        intent="signin"
        providers={providers}
      />
      <form ref={formRef} className="editorial-form" action={action}>
        <input name="audience" type="hidden" value={audience} />
        <input name="locale" type="hidden" value={locale} />
        <TurnstileField resetSignal={resetSignal} />
        <label htmlFor="login-email">
          {copy(audience === "employer" ? "accountEmailLabel" : "emailLabel")}
          <input
            id="login-email"
            aria-describedby={
              state.message !== "idle" ? "login-form-message" : undefined
            }
            aria-invalid={state.status === "error"}
            autoComplete="email"
            name="email"
            required
            type="email"
          />
        </label>
        <div className="editorial-field">
          <label htmlFor="login-password">{copy("passwordLabel")}</label>
          <span className="editorial-password-field">
            <input
              id="login-password"
              autoComplete="current-password"
              name="password"
              required
              type={passwordVisible ? "text" : "password"}
            />
            <button
              type="button"
              className="editorial-password-toggle"
              aria-label={copy(passwordVisible ? "hidePassword" : "showPassword")}
              aria-pressed={passwordVisible}
              onClick={() => setPasswordVisible((visible) => !visible)}
            >
              {passwordVisible ? <EyeOff size={18} /> : <Eye size={18} />}
            </button>
          </span>
        </div>
        <div className="editorial-form-utility">
          <span aria-hidden="true" />
          <Link href="/forgot-password">{copy("forgotPassword")}</Link>
        </div>
        <button
          className="button button-dark editorial-submit editorial-auth-email-button"
          disabled={pending}
          type="submit"
        >
          <LogIn size={17} aria-hidden="true" />
          {pending
            ? copy("signingIn")
            : copy(
                audience === "employer" ? "employerSignIn" : "candidateSignIn",
              )}
        </button>
        <p className="editorial-form-footnote">
          {copy("noAccount")}{" "}
          <Link href={audience === "employer" ? "/employer/register" : "/candidate/register"}>
            {copy(
              audience === "employer"
                ? "createEmployerAccountLink"
                : "createCandidateAccountLink",
            )}
          </Link>
        </p>
      </form>
      {captchaBlocked ? (
        <CaptchaNotice />
      ) : (
        state.message !== "idle" && (
          <div className="editorial-form-status">
            <p
              aria-live="polite"
              className="editorial-form-message"
              data-status={state.status}
              id="login-form-message"
              role={state.status === "error" ? "alert" : "status"}
            >
              {copy(`messages.${state.message}`)}
            </p>
            {state.message === "emailNotConfirmed" && state.email ? (
              <ResendConfirmationForm email={state.email} audience={audience} />
            ) : null}
          </div>
        )
      )}
    </>
  );
}
