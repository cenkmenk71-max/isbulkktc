#!/usr/bin/env node
// Synchronize only repository-owned Supabase Auth email templates and subjects.
// Deliberately does not push the rest of config.toml (site URL, SMTP, OAuth,
// CAPTCHA, MFA, redirect allowlist, and rate limits are environment-specific).

import {
  AUTH_TEMPLATE_FILES,
  evaluateAuthTemplateDrift,
  notificationFlagKey,
  readRepoAuthTemplate,
  readRepoTemplateSubject,
  readRepoNotificationEnabled,
} from "./verify-auth-config.mjs";

const projectRef = process.env.SUPABASE_PROJECT_REF?.trim();
const accessToken = process.env.SUPABASE_ACCESS_TOKEN;

if (!projectRef || !accessToken) {
  throw new Error("SUPABASE_PROJECT_REF and SUPABASE_ACCESS_TOKEN are required.");
}

const endpoint = `https://api.supabase.com/v1/projects/${encodeURIComponent(projectRef)}/config/auth`;
const headers = {
  Authorization: `Bearer ${accessToken}`,
  Accept: "application/json",
  "Content-Type": "application/json",
};

async function readHostedAuthConfig() {
  const response = await fetch(endpoint, { headers });
  if (!response.ok) {
    throw new Error(`Could not read hosted Supabase Auth config (HTTP ${response.status}).`);
  }
  return response.json();
}

function buildTemplatePatch() {
  const patch = {};
  for (const [name] of Object.entries(AUTH_TEMPLATE_FILES)) {
    const content = readRepoAuthTemplate(name);
    const subject = readRepoTemplateSubject(name);
    if (typeof content !== "string" || content.trim() === "") {
      throw new Error(`Repository Auth template is missing or empty: ${name}.`);
    }
    if (typeof subject !== "string" || subject.trim() === "") {
      throw new Error(`Repository Auth subject is missing or empty: ${name}.`);
    }
    patch[`mailer_templates_${name}_content`] = content;
    patch[`mailer_subjects_${name}`] = subject;

    const enabled = readRepoNotificationEnabled(name);
    if (typeof enabled === "boolean") {
      patch[notificationFlagKey(name)] = enabled;
    }
  }
  return patch;
}

const patch = buildTemplatePatch();
// Read first so missing access or a wrong project ref fails before any write.
await readHostedAuthConfig();

const update = await fetch(endpoint, {
  method: "PATCH",
  headers,
  body: JSON.stringify(patch),
});
if (!update.ok) {
  throw new Error(`Supabase Auth template update failed (HTTP ${update.status}).`);
}

// Verify the hosted values after the write; never treat an accepted PATCH alone
// as proof that GoTrue now serves the repository's exact templates.
const hosted = await readHostedAuthConfig();
const drift = evaluateAuthTemplateDrift(hosted);
if (drift.length > 0) {
  throw new Error(`Supabase Auth template verification found ${drift.length} mismatch(es).`);
}

console.log(
  `Supabase Auth email sync verified: ${Object.keys(AUTH_TEMPLATE_FILES).length} templates, ${Object.keys(patch).length} pinned settings.`,
);
