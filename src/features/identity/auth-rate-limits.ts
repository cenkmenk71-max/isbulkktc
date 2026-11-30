import { createRateLimiter } from "@/features/abuse/rate-limit";

/**
 * Application-level abuse controls for the credential endpoints (#418 §7, #505).
 *
 * `signIn` and `requestPasswordReset` are the two endpoints #418 names under
 * "Rate limit: giriş denemesi, şifre sıfırlama talebi"; `signUp` and
 * `resendConfirmation` are their mail-fan-out siblings (#505), which hand
 * `supabase.auth` an address the caller chose and so mail it a confirmation
 * link. None of the four carried a bound: a publishable key is enough to POST
 * `/auth/v1/token?grant_type=password`, `/auth/v1/recover` or `/auth/v1/resend`
 * directly, and the hosted project does not enforce its captcha, so an unlimited
 * password guess and an unlimited mail fan-out both lived one HTTP call away.
 * This limiter runs in the server action, above Supabase, so the app path is
 * bounded the same way the feedback/sales forms already are
 * (`src/features/abuse/limits.ts`).
 *
 * The window and the budgets mirror that module's reasoning: ten minutes is
 * short enough to bound a flood and long enough that a visitor whose first
 * attempt failed is not locked out. Each action is keyed on both the client
 * address and the submitted address, so neither one origin nor one victim
 * mailbox can be driven without limit.
 *
 * The address budget is deliberately looser than the per-account budget: a
 * shared/NAT egress (an office, a mobile carrier, the CI runner) puts many
 * legitimate visitors behind one address, and locking them out to stop a spray
 * would trade a brute-force risk for a denial of service. The per-account
 * budget is the tight one, because that is the guess rate a single account
 * actually sees. As in `src/features/abuse/rate-limit.ts` the state is per
 * process and best-effort — the effective limit is `limit × instances` — which
 * still bounds an unbounded loop.
 */
const windowMs = 10 * 60 * 1000;

export const signInThrottle = {
  /** Per client address. Loose enough for a shared egress; caps one origin. */
  address: createRateLimiter({ limit: 30, windowMs }),
  /** Per submitted address. The brute-force budget for one account. */
  email: createRateLimiter({ limit: 10, windowMs }),
};

export const passwordResetThrottle = {
  /** Per client address. Caps a reset-mail fan-out from one origin. */
  address: createRateLimiter({ limit: 10, windowMs }),
  /** Per submitted address. Keeps one victim mailbox from being flooded. */
  email: createRateLimiter({ limit: 5, windowMs }),
};

/**
 * Sign-up mails a confirmation link to the submitted address, so it is a
 * mail-fan-out endpoint with the same posture as the reset flow. The budgets
 * mirror `passwordResetThrottle`: a human signs up once and rarely retries, so
 * five attempts per mailbox comfortably covers a mistyped form while a loop is
 * stopped, and the origin budget caps one address without locking out a shared
 * egress.
 */
export const signUpThrottle = {
  /** Per client address. Caps a sign-up-mail fan-out from one origin. */
  address: createRateLimiter({ limit: 10, windowMs }),
  /** Per submitted address. Keeps one victim mailbox from being flooded. */
  email: createRateLimiter({ limit: 5, windowMs }),
};

/**
 * `resendConfirmation` re-mails the confirmation link to an arbitrary address
 * by design, so it is the loosest fan-out of the four and the one a script
 * would reach for. Same budgets as `passwordResetThrottle`.
 */
export const resendConfirmationThrottle = {
  /** Per client address. Caps a confirmation-mail fan-out from one origin. */
  address: createRateLimiter({ limit: 10, windowMs }),
  /** Per submitted address. Keeps one victim mailbox from being flooded. */
  email: createRateLimiter({ limit: 5, windowMs }),
};


/**
 * Self-service account erasure is irreversible and needs a dedicated budget.
 * Both dimensions use the shared bounded limiter implementation, so
 * attacker-controlled IPs cannot grow an unbounded Map in one instance.
 *
 * Important: this is an in-memory, per-process limit, not a distributed quota.
 * Vercel can serve requests on separate instances, so the effective limit may
 * exceed 3 attempts/hour across the deployment. The authenticated-user bucket
 * also protects a single account within each instance, but strict global
 * enforcement requires a shared atomic store or a database-backed quota.
 */
const accountDeletionWindowMs = 60 * 60 * 1000;

export const deleteAccountThrottle = {
  address: createRateLimiter({
    limit: 3,
    windowMs: accountDeletionWindowMs,
  }),
  user: createRateLimiter({
    limit: 3,
    windowMs: accountDeletionWindowMs,
  }),
};

/**
 * OAuth start does not submit a credential or mail an address — it redirects
 * the browser to the provider — so there is no per-email budget to enforce.
 * One per-address budget caps redirect loops from a single origin against the
 * provider's authorization endpoint.
 */
export const oauthStartThrottle = {
  /** Per client address. Caps OAuth redirect initiation from one origin. */
  address: createRateLimiter({ limit: 20, windowMs }),
};
