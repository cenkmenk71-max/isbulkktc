#!/usr/bin/env bash
set -Eeuo pipefail

# This guard is for a real Production deploy only. CI dry-runs and QA builds
# remain possible without production-only credentials.
if [[ "${BUILD_ENVIRONMENT:-staging}" != "production" || "${CF_DRY_RUN:-0}" == "1" ]]; then
  exit 0
fi

required=(
  SUPABASE_SERVICE_ROLE_KEY
  CRON_SECRET
  ENGAGEMENT_CRON_SECRET
  MARKETING_CRON_SECRET
  RESEND_API_KEY
  RESEND_WEBHOOK_SECRET
  RESEND_FROM_EMAIL
)
missing=()

for name in "${required[@]}"; do
  if [[ -z "${!name:-}" ]]; then
    missing+=("$name")
  fi
done

if [[ -n "${SUPABASE_SERVICE_ROLE_KEY:-}" ]] &&
   [[ ! "${SUPABASE_SERVICE_ROLE_KEY}" =~ ^eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$ ]] &&
   [[ ! "${SUPABASE_SERVICE_ROLE_KEY}" =~ ^sb_secret_[A-Za-z0-9_-]+$ ]]; then
  echo "Production deploy blocked: SUPABASE_SERVICE_ROLE_KEY is not a recognized Supabase service-role key format." >&2
  exit 1
fi

if [[ -n "${RESEND_API_KEY:-}" && ! "${RESEND_API_KEY}" =~ ^re_[A-Za-z0-9_-]+$ ]]; then
  echo "Production deploy blocked: RESEND_API_KEY is not a recognized Resend API key format." >&2
  exit 1
fi

if [[ -n "${RESEND_WEBHOOK_SECRET:-}" && ! "${RESEND_WEBHOOK_SECRET}" =~ ^whsec_[A-Za-z0-9_-]+$ ]]; then
  echo "Production deploy blocked: RESEND_WEBHOOK_SECRET is not a recognized Svix/Resend signing-secret format." >&2
  exit 1
fi

# VAPID is optional at application level, but a partial key pair is never safe.
if [[ -n "${VAPID_PUBLIC_KEY:-}" && -z "${VAPID_PRIVATE_KEY:-}" ]] ||
   [[ -z "${VAPID_PUBLIC_KEY:-}" && -n "${VAPID_PRIVATE_KEY:-}" ]]; then
  echo "Production deploy blocked: VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY must be configured together." >&2
  exit 1
fi

if (("${#missing[@]}" > 0)); then
  printf 'Production deploy blocked; missing required environment variables: %s\n' "${missing[*]}" >&2
  exit 1
fi
