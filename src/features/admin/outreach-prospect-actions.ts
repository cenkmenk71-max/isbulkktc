"use server";

import { z } from "zod";
import {
  getPlatformAdminMfaStatus,
  requirePlatformRole,
} from "@/server/dal/user";
import { createSupabaseServerClient } from "@/server/db/supabase-server";

const ProspectRowsSchema = z.array(z.object({
  id: z.string().uuid(),
  identity_key: z.string(),
  prospect_type: z.enum(["company", "anonymous_employer"]),
  display_name: z.string().nullable(),
  status: z.string(),
}));
const SourceRowsSchema = z.array(z.object({
  prospect_id: z.string().uuid(),
  page_number: z.number().int().positive().nullable(),
  source_label: z.string(),
  publisher_name: z.string().nullable(),
}));
const ContactRowsSchema = z.array(z.object({
  id: z.string().uuid(),
  prospect_id: z.string().uuid(),
  contact_kind: z.enum(["phone", "email", "website"]),
  contact_role: z.enum(["employer", "intermediary", "source"]),
  contact_display_name: z.string().nullable(),
  value_original: z.string(),
}));
const NeedRowsSchema = z.array(z.object({
  prospect_id: z.string().uuid(),
  position_title: z.string(),
  location_text: z.string().nullable(),
  employment_type: z.string().nullable(),
  deadline_local_text: z.string().nullable(),
  status: z.string(),
}));
const PermissionRowsSchema = z.array(z.object({
  contact_id: z.string().uuid(),
  permission_status: z.enum([
    "not_established",
    "pending_confirmation",
    "confirmed",
    "withdrawn",
  ]),
}));

type ReadResult = {
  data: unknown[] | null;
  error: { message?: string; code?: string } | null;
};
type ReadBuilder = {
  order(
    column: string,
    options?: { ascending?: boolean },
  ): PromiseLike<ReadResult>;
};
type ReadTable = {
  select(columns: string): ReadBuilder;
};
type OutreachCrmReader = {
  from(table: string): ReadTable;
};

export type OutreachProspectView = {
  id: string;
  identityKey: string;
  displayName: string | null;
  prospectType: "company" | "anonymous_employer";
  status: string;
  sources: Array<{
    pageNumber: number | null;
    sourceLabel: string;
    publisherName: string | null;
  }>;
  contacts: Array<{
    id: string;
    kind: "phone" | "email" | "website";
    role: "employer" | "intermediary" | "source";
    displayName: string | null;
    value: string;
    permissionStatus: "not_established" | "pending_confirmation" | "confirmed" | "withdrawn";
  }>;
  jobNeeds: Array<{
    positionTitle: string;
    locationText: string | null;
    employmentType: string | null;
    deadlineLocalText: string | null;
    status: string;
  }>;
};

/**
 * Admin-only, MFA-protected read model for the private prospect CRM.
 * The authenticated session client is used deliberately: table RLS must
 * authorize this read, and service-role access is not exposed to the UI.
 */
export type OutreachProspectsResult = {
  available: boolean;
  prospects: OutreachProspectView[];
};

export async function getOutreachProspects(): Promise<OutreachProspectsResult> {
  await requirePlatformRole("platform_admin");
  const mfa = await getPlatformAdminMfaStatus();
  if (!mfa.aal2) {
    throw new Error("A current administrator MFA verification is required.");
  }

  const supabase = await createSupabaseServerClient();
  const reader = supabase as unknown as OutreachCrmReader;

  const [prospectResult, sourceResult, contactResult, needResult, permissionResult] =
    await Promise.all([
      reader.from("outreach_prospects")
        .select("id,identity_key,prospect_type,display_name,status")
        .order("identity_key", { ascending: true }),
      reader.from("outreach_prospect_sources")
        .select("prospect_id,page_number,source_label,publisher_name")
        .order("page_number", { ascending: true }),
      reader.from("outreach_prospect_contacts")
        .select("id,prospect_id,contact_kind,contact_role,contact_display_name,value_original")
        .order("created_at", { ascending: true }),
      reader.from("outreach_prospect_job_needs")
        .select("prospect_id,position_title,location_text,employment_type,deadline_local_text,status")
        .order("position_title", { ascending: true }),
      reader.from("outreach_contact_permissions")
        .select("contact_id,permission_status")
        .order("created_at", { ascending: true }),
    ]);

  const failures = [
    prospectResult.error,
    sourceResult.error,
    contactResult.error,
    needResult.error,
    permissionResult.error,
  ].filter(Boolean);

  if (failures.length > 0) {
    console.error("Outreach CRM read failed.", {
      codes: failures.map((failure) => failure?.code ?? "unknown"),
    });
    return { available: false, prospects: [] };
  }

  const prospects = ProspectRowsSchema.safeParse(prospectResult.data ?? []);
  const sources = SourceRowsSchema.safeParse(sourceResult.data ?? []);
  const contacts = ContactRowsSchema.safeParse(contactResult.data ?? []);
  const needs = NeedRowsSchema.safeParse(needResult.data ?? []);
  const permissions = PermissionRowsSchema.safeParse(permissionResult.data ?? []);

  if (!prospects.success || !sources.success || !contacts.success || !needs.success || !permissions.success) {
    console.error("Outreach CRM returned an unexpected data shape.");
    return { available: false, prospects: [] };
  }

  const permissionByContact = new Map(
    permissions.data.map((permission) => [permission.contact_id, permission.permission_status]),
  );

  return { available: true, prospects: prospects.data.map((prospect) => ({
    id: prospect.id,
    identityKey: prospect.identity_key,
    displayName: prospect.display_name,
    prospectType: prospect.prospect_type,
    status: prospect.status,
    sources: sources.data
      .filter((source) => source.prospect_id === prospect.id)
      .map((source) => ({
        pageNumber: source.page_number,
        sourceLabel: source.source_label,
        publisherName: source.publisher_name,
      })),
    contacts: contacts.data
      .filter((contact) => contact.prospect_id === prospect.id)
      .map((contact) => ({
        id: contact.id,
        kind: contact.contact_kind,
        role: contact.contact_role,
        displayName: contact.contact_display_name,
        value: contact.value_original,
        permissionStatus: permissionByContact.get(contact.id) ?? "not_established",
      })),
    jobNeeds: needs.data
      .filter((need) => need.prospect_id === prospect.id)
      .map((need) => ({
        positionTitle: need.position_title,
        locationText: need.location_text,
        employmentType: need.employment_type,
        deadlineLocalText: need.deadline_local_text,
        status: need.status,
      })),
  })) };
}
