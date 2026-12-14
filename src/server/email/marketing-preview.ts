import "server-only";

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import * as render from "../../../supabase/functions/_shared/email-render.ts";
import { EMAIL_LOCALES, type EmailLocale } from "../../../supabase/functions/_shared/email-copy.ts";
import * as companyProfileRender from "./company-profile-render";
import {
  renderCompanyProfileVerifiedAdminEmail,
  renderCompanyProfileVerifiedEmployerEmail,
} from "./company-profile-verified-render";
import { renderJobPublishedAdminEmail } from "./job-published-admin-render";
import { renderJobMatchAlert } from "./job-match-alert-render";
import { renderPackageActivationEmail } from "./package-activation-render";
import {
  buildTemplates,
  NATIVE_GOTRUE_TEMPLATES,
  previewUnsubscribeUrl,
  renderGoTrueTemplatePreview,
  renderTemplate,
} from "../../../scripts/email-preview.mjs";

export type AdminEmailPreview = {
  id: string;
  title: string;
  category: string;
  subject: string;
  html: string;
  text: string;
};

type Rendered = { subject: string; html: string; text: string };
type TemplateFactory = (unsubscribeUrl?: string) => Rendered;

const TEMPLATE_META: Record<string, { title: string; category: string }> = {
  "auth-confirmation": { title: "Hesap doğrulama", category: "account" },
  "auth-recovery": { title: "Şifre sıfırlama", category: "account" },
  "auth-reauthentication": { title: "Yeniden kimlik doğrulama", category: "account" },
  "auth-password-changed": { title: "Şifre değişikliği bildirimi", category: "account" },
  "auth-source-confirmation": { title: "Supabase · Hesap doğrulama", category: "account" },
  "auth-source-recovery": { title: "Supabase · Şifre sıfırlama", category: "account" },
  "auth-source-invite": { title: "Supabase · Hesap daveti", category: "account" },
  "auth-source-magic-link": { title: "Supabase · Magic link", category: "account" },
  "auth-source-email-change": { title: "Supabase · E-posta değişikliği", category: "account" },
  "auth-source-reauthentication": { title: "Supabase · Yeniden doğrulama", category: "account" },
  "auth-source-password-changed": { title: "Supabase · Şifre değişikliği", category: "account" },
  "welcome-candidate": { title: "Aday hoş geldin", category: "candidate" },
  "welcome-employer": { title: "İşveren hoş geldin", category: "employer" },
  "notification-candidate-applied": { title: "Aday başvuru bildirimi", category: "candidate" },
  "notification-employer-applied": { title: "İşverene yeni başvuru bildirimi", category: "employer" },
  "notification-viewed": { title: "Başvuru görüntülendi bildirimi", category: "candidate" },
  "notification-status": { title: "Başvuru durum değişikliği", category: "candidate" },
  "feedback-ack": { title: "Geri bildirim alındı", category: "candidate" },
  "feedback-team": { title: "Yönetim · Geri bildirim", category: "admin" },
  "job-published": { title: "İlan yayımlandı", category: "employer" },
  "job-published-admin": { title: "Yönetim · Yeni ilan bildirimi", category: "admin" },
  "resume-received": { title: "CV profili oluşturuldu", category: "candidate" },
  "resume-updated": { title: "CV profili güncellendi", category: "candidate" },
  "sales-ack": { title: "Paket talebi alındı", category: "employer" },
  "sales-team": { title: "Yönetim · Paket talebi", category: "admin" },
  "marketing-consent-confirmation": { title: "Tanıtım izni doğrulama", category: "marketing" },
  "company-profile-ack": { title: "Şirket profili alındı", category: "employer" },
  "company-profile-team": { title: "Yönetim · Şirket profili incelemesi", category: "admin" },
  "company-profile-verified-employer": { title: "Şirket profili doğrulandı", category: "employer" },
  "company-profile-verified-admin": { title: "Yönetim · Şirket profili doğrulandı", category: "admin" },
  "package-activated": { title: "İlan paketi aktifleştirildi", category: "employer" },
  "job-match-alert": { title: "Adaya uygun ilan eşleşmesi", category: "candidate" },
  engagement: { title: "Aday ilan önerileri", category: "marketing" },
  marketing: { title: "İşveren tanıtım e-postası", category: "marketing" },
};

/**
 * Builds a read-only gallery from the same renderers used by production mail
 * delivery. Every preview uses fixed example data and placeholder-only links;
 * this function never contacts the mail provider or sends a message.
 */
export function getAdminEmailPreviewCatalog(): Record<EmailLocale, AdminEmailPreview[]> {
  return Object.fromEntries(
    EMAIL_LOCALES.map((locale) => {
      const siteUrl =
        locale === "tr" ? "https://isbulkktc.com/" : `https://isbulkktc.com/${locale}/`;
      const site = { locale, siteUrl };
      const route = (pathname = "") =>
        new URL(pathname.startsWith("/") ? pathname.slice(1) : pathname, siteUrl).toString();

      const goTrue = locale === "he"
        ? {}
        : Object.fromEntries(
            NATIVE_GOTRUE_TEMPLATES.map(({ name, filename }) => {
              const source = readFileSync(
                resolve(process.cwd(), "supabase", "templates", filename),
                "utf8",
              );
              return [name, renderGoTrueTemplatePreview(source, locale)];
            }),
          );

      const templates = buildTemplates(
        render,
        site,
        companyProfileRender,
        goTrue,
      ) as Record<string, TemplateFactory>;

      templates["marketing-consent-confirmation"] = () =>
        render.renderMarketingConsentConfirmation({
          ...site,
          confirmationUrl: route("api/email/confirm-marketing?token=PREVIEW-ONLY"),
        });

      templates["company-profile-verified-employer"] = () =>
        renderCompanyProfileVerifiedEmployerEmail({
          ...site,
          companyName: "Örnek Teknoloji Ltd.",
          categories: "Teknoloji, Yazılım",
          website: "https://example.com",
          phone: "+90 539 000 00 00",
          publicEmail: "ik@example.com",
          address: "Girne",
          actionUrl: route("packages?companySetup=completed"),
        });

      templates["company-profile-verified-admin"] = () =>
        renderCompanyProfileVerifiedAdminEmail({
          ...site,
          companyName: "Örnek Teknoloji Ltd.",
          categories: "Teknoloji, Yazılım",
          website: "https://example.com",
          phone: "+90 539 000 00 00",
          publicEmail: "ik@example.com",
          address: "Girne",
          submittedBy: "mehmet@example.com",
          actionUrl: route("admin/company-profiles"),
        });

      templates["job-published-admin"] = () =>
        renderJobPublishedAdminEmail({
          ...site,
          companyName: "Örnek Teknoloji Ltd.",
          jobTitle: "Kıdemli Frontend Geliştirici",
          district: "Girne",
          durationDays: 30,
          jobSlug: "ornek-frontend",
          actionUrl: route("jobs"),
          adminLink: route("admin/jobs"),
        });

      templates["package-activated"] = () =>
        renderPackageActivationEmail({
          ...site,
          companyName: "Örnek Teknoloji Ltd.",
          packageName: "Büyüme",
          maxJobs: 5,
          expiresAt: "2027-01-15T12:00:00.000Z",
          actionUrl: route("company/jobs/new"),
        });

      templates["job-match-alert"] = () =>
        renderJobMatchAlert({
          ...site,
          name: "Esra Kapli",
          jobs: [
            {
              title: "Kıdemli Frontend Geliştirici",
              company: "Örnek Teknoloji Ltd.",
              url: route("jobs/ornek-frontend"),
            },
            {
              title: "Ürün Yöneticisi",
              company: "Kıbrıs Dijital",
              url: route("jobs/ornek-urun"),
            },
          ],
          jobsUrl: route("jobs"),
          unsubscribeUrl: previewUnsubscribeUrl("engagement")!,
        });

      const ids = Object.keys(templates).filter(
        (id) => locale !== "he" || id === "marketing",
      );
      const previews = ids.map((id) => {
        const output = renderTemplate(
          templates,
          id,
          previewUnsubscribeUrl(id) ?? undefined,
        );
        const meta = TEMPLATE_META[id] ?? { title: id, category: "other" };
        return {
          id,
          title: meta.title,
          category: meta.category,
          subject: output.subject,
          html: output.html,
          text: output.text,
        };
      });

      return [locale, previews];
    }),
  ) as Record<EmailLocale, AdminEmailPreview[]>;
}
