import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import {
  companyProfileSubmissionReviewSchema,
  companyVerificationReviewSchema,
  companyProfileSchema,
  createCompanySchema,
} from "../../src/features/companies/schemas";
import {
  oauthSignInSchema,
  requestPasswordResetSchema,
  signInSchema,
  signUpSchema,
  updatePasswordSchema,
  accountAudienceSchema,
} from "../../src/features/identity/schemas";
import { parseEnabledOAuthProviders } from "../../src/features/identity/oauth-providers";
import {
  createOAuthSignupIntent,
  isNewOAuthAccount,
  parseOAuthSignupIntent,
} from "../../src/features/identity/oauth-signup-intent";
import { slugifyCompanyName } from "../../src/features/companies/company-slug";

test("company creation trims the name and does not require a client-supplied slug", () => {
  assert.deepEqual(
    createCompanySchema.parse({
      name: " Örnek Şirket ",
      slug: "../client-value-is-ignored",
    }),
    { name: "Örnek Şirket" },
  );
  assert.equal(slugifyCompanyName("Örnek Şirket"), "ornek-sirket");
});

test("company profile submissions accept only the six supported districts", () => {
  const profile = {
    companyId: "00000000-0000-4000-8000-000000000001",
    companyName: "Example Ltd.",
    profileDescription: "",
    categoriesText: "",
    website: "",
    phone: "",
    publicEmail: "",
    address: "",
    municipality: "Mağusa",
    directoryTarget: "",
  };

  assert.equal(companyProfileSchema.safeParse(profile).success, true);
  assert.equal(
    companyProfileSchema.safeParse({
      ...profile,
      municipality: "Gazimağusa",
    }).success,
    false,
  );
  assert.equal(
    companyProfileSchema.safeParse({
      ...profile,
      municipality: "Küçük Kaymaklı",
    }).success,
    false,
  );
});

test("company creation rejects invalid names and ignores a caller-defined slug", () => {
  for (const name of ["", "A", "x".repeat(121)]) {
    assert.equal(createCompanySchema.safeParse({ name }).success, false);
  }

  const parsed = createCompanySchema.parse({
    name: "Geçerli Şirket",
    slug: "../admin",
  });
  assert.deepEqual(parsed, { name: "Geçerli Şirket" });

  const generated = slugifyCompanyName("Geçerli Şirket");
  assert.match(generated, /^[a-z0-9]+(?:-[a-z0-9]+)*$/);
  assert.ok(generated.length >= 2 && generated.length <= 80);
});

test("company verification review accepts only a UUID and explicit review decision", () => {
  const valid = {
    companyId: "00000000-0000-4000-8000-000000000001",
    decision: "verified",
  };

  assert.deepEqual(companyVerificationReviewSchema.parse(valid), valid);
  assert.equal(
    companyVerificationReviewSchema.safeParse({
      ...valid,
      decision: "suspended",
    }).success,
    false,
  );
  assert.equal(
    companyVerificationReviewSchema.safeParse({
      ...valid,
      companyId: "not-a-uuid",
    }).success,
    false,
  );
});

test("company profile review validates its target, decision, and note on the server", () => {
  const valid = {
    submissionId: "00000000-0000-4000-8000-000000000001",
    decision: "approved",
    reviewNote: "Reviewed",
  };

  assert.deepEqual(companyProfileSubmissionReviewSchema.parse(valid), valid);
  assert.equal(
    companyProfileSubmissionReviewSchema.safeParse({
      ...valid,
      submissionId: "not-a-uuid",
    }).success,
    false,
  );
  assert.equal(
    companyProfileSubmissionReviewSchema.safeParse({
      ...valid,
      decision: "pending",
    }).success,
    false,
  );
  assert.equal(
    companyProfileSubmissionReviewSchema.safeParse({
      ...valid,
      reviewNote: "x".repeat(1_001),
    }).success,
    false,
  );
});

test("registration enforces input bounds and accepts each supported language", () => {
  assert.deepEqual(
    signUpSchema.parse({
      displayName: " Aday ",
      email: " Aday@Example.COM ",
      password: "correct-horse",
      audience: "candidate",
      locale: "tr",
    }),
    {
      displayName: "Aday",
      email: "aday@example.com",
      password: "correct-horse",
      audience: "candidate",
      locale: "tr",
    },
  );

  assert.equal(
    signUpSchema.safeParse({
      displayName: "A",
      email: "aday@example.com",
      password: "correct-horse",
      audience: "candidate",
      locale: "tr",
    }).success,
    false,
  );

  assert.equal(
    signUpSchema.safeParse({
      displayName: "Company contact",
      email: "contact@example.com",
      password: "correct-horse",
      audience: "employer",
      locale: "en",
    }).success,
    true,
  );
  for (const locale of ["tr", "en", "ru", "el", "fa", "de"]) {
    assert.equal(
      signUpSchema.safeParse({
        displayName: "Company contact",
        email: "contact@example.com",
        password: "correct-horse",
        audience: "employer",
        locale,
      }).success,
      true,
    );
  }
  assert.equal(
    signUpSchema.safeParse({
      displayName: "Company contact",
      email: "contact@example.com",
      password: "correct-horse",
      audience: "employer",
      locale: "xx",
    }).success,
    false,
  );
});

test("sign-in requires valid credentials, audience, and language", () => {
  assert.deepEqual(
    signInSchema.parse({
      email: "Employer@Example.com",
      password: "valid-password",
      audience: "employer",
      locale: "fa",
    }),
    {
      email: "employer@example.com",
      password: "valid-password",
      audience: "employer",
      locale: "fa",
    },
  );
  assert.equal(signInSchema.safeParse({
    email: "",
    password: "",
    audience: "candidate",
    locale: "tr",
  }).success, false);
  assert.equal(
    signInSchema.safeParse({
      email: "candidate@example.com",
      password: "secret",
      audience: "admin",
      locale: "en",
    }).success,
    false,
  );
  assert.equal(signInSchema.safeParse({
    email: "candidate@example.com",
    password: "secret",
    audience: "candidate",
    locale: "xx",
  }).success, false);
});

test("audience is a required choice with no default", () => {
  assert.equal(accountAudienceSchema.safeParse("candidate").success, true);
  assert.equal(accountAudienceSchema.safeParse("employer").success, true);
  assert.equal(accountAudienceSchema.safeParse(undefined).success, false);
  assert.equal(accountAudienceSchema.safeParse(null).success, false);
  assert.equal(accountAudienceSchema.safeParse("admin").success, false);
});

test("OAuth accepts only supported providers, audiences, and locales", () => {
  assert.deepEqual(
    oauthSignInSchema.parse({
      provider: "linkedin_oidc",
      audience: "employer",
      locale: "en",
      intent: "signup",
    }),
    {
      provider: "linkedin_oidc",
      audience: "employer",
      locale: "en",
      intent: "signup",
    },
  );

  for (const provider of ["instagram", "whatsapp", "unknown"]) {
    assert.equal(
      oauthSignInSchema.safeParse({
        provider,
        audience: "candidate",
        locale: "tr",
        intent: "signin",
      }).success,
      false,
    );
  }
  assert.equal(
    oauthSignInSchema.safeParse({
      provider: "google",
      audience: "admin",
      locale: "tr",
      intent: "signin",
    }).success,
    false,
  );
  assert.equal(
    oauthSignInSchema.safeParse({
      provider: "linkedin_oidc",
      audience: "candidate",
      locale: "xx",
      intent: "signin",
    }).success,
    false,
  );
  assert.equal(
    oauthSignInSchema.safeParse({
      provider: "google",
      audience: "candidate",
      locale: "tr",
      intent: "admin",
    }).success,
    false,
  );
});

test("OAuth signup locale intent accepts only fresh supported locale state", () => {
  const now = Date.UTC(2026, 9, 22, 12);
  const value = createOAuthSignupIntent("fa", now);

  assert.deepEqual(parseOAuthSignupIntent(value, now), {
    locale: "fa",
    initiatedAt: now,
  });
  assert.deepEqual(parseOAuthSignupIntent("he:1792670400000", now), {
    locale: "he",
    initiatedAt: 1792670400000,
  });
  assert.equal(parseOAuthSignupIntent("en:not-a-timestamp", now), null);
  assert.equal(parseOAuthSignupIntent("en:1792660000000", now), null);
  assert.ok(parseOAuthSignupIntent(`en:${now + 5_000}`, now));
  assert.equal(parseOAuthSignupIntent(`en:${now + 31_000}`, now), null);
});

test("OAuth signup locale applies only to an account created during that signup flow", () => {
  const now = Date.UTC(2026, 9, 22, 12);
  const intent = parseOAuthSignupIntent(
    createOAuthSignupIntent("de", now),
    now,
  );
  assert.ok(intent);

  assert.equal(
    isNewOAuthAccount(new Date(now + 5_000).toISOString(), intent, now + 10_000),
    true,
  );
  assert.equal(
    isNewOAuthAccount(new Date(now - 60_000).toISOString(), intent, now),
    false,
  );
  assert.equal(isNewOAuthAccount("invalid", intent, now), false);
});

test("OAuth availability is explicit, deduplicated, and rejects unknown providers", () => {
  assert.deepEqual(parseEnabledOAuthProviders(undefined), []);
  assert.deepEqual(parseEnabledOAuthProviders("google, linkedin_oidc,google"), [
    "google",
    "linkedin_oidc",
  ]);
  assert.throws(
    () => parseEnabledOAuthProviders("google,instagram"),
    /AUTH_OAUTH_PROVIDERS/,
  );
});

test("password reset requests canonicalize the email and reject bad locales", () => {
  assert.deepEqual(
    requestPasswordResetSchema.parse({
      email: "  Aday@Example.COM ",
      locale: "tr",
    }),
    { email: "aday@example.com", locale: "tr" },
  );

  assert.equal(
    requestPasswordResetSchema.safeParse({ email: "not-an-email", locale: "tr" })
      .success,
    false,
  );
  assert.equal(
    requestPasswordResetSchema.safeParse({ email: "a@b.com", locale: "xx" })
      .success,
    false,
  );
});

test("password updates enforce the shared ten-character minimum", () => {
  assert.equal(
    updatePasswordSchema.safeParse({
      password: "a".repeat(10),
      confirmPassword: "a".repeat(10),
      locale: "en",
    })
      .success,
    true,
  );
  assert.equal(
    updatePasswordSchema.safeParse({
      password: "a".repeat(9),
      confirmPassword: "a".repeat(9),
      locale: "en",
    })
      .success,
    false,
  );
  assert.equal(
    updatePasswordSchema.safeParse({
      password: "a".repeat(129),
      confirmPassword: "a".repeat(129),
      locale: "en",
    })
      .success,
    false,
  );
  assert.equal(
    updatePasswordSchema.safeParse({
      password: "a".repeat(10),
      confirmPassword: "b".repeat(10),
      locale: "en",
    }).success,
    false,
  );
});

// `startOAuthSignIn` used to build its schema input from provider/audience/locale
// only, while `oauthSignInSchema` requires `intent`. Every social button then
// failed validation and returned `invalid` before Supabase was called — invisible
// while the providers were disabled, and the reason sign-in never redirected.
// This reads the action source so the two stay in step.
test("the OAuth action passes every field its schema requires", () => {
  const source = readFileSync(
    new URL("../../src/features/identity/actions.ts", import.meta.url),
    "utf8",
  );
  const parseCall = source.slice(
    source.indexOf("oauthSignInSchema.safeParse"),
    source.indexOf("if (!result.success) return invalidForm"),
  );
  for (const field of Object.keys(oauthSignInSchema.shape)) {
    assert.match(
      parseCall,
      new RegExp(`formData\\.get\\("${field}"\\)`),
      `startOAuthSignIn must read "${field}" from the form`,
    );
  }
});
