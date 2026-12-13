"use server";

import { z } from "zod";
import type { OutreachProspectsResult } from "./outreach-prospect-types";
import { getPlatformAdminMfaStatus, requirePlatformRole } from "@/server/dal/user";
import { createSupabaseServerClient } from "@/server/db/supabase-server";

const PAGE_SIZE = 25;
const RELATED_ROW_LIMIT = 1000;
const ProspectRowsSchema = z.array(z.object({
  id: z.string().uuid(), identity_key: z.string(),
  prospect_type: z.enum(["company", "anonymous_employer"]),
  display_name: z.string().nullable(), status: z.string(),
}));
const SourceRowsSchema = z.array(z.object({
  id: z.string().uuid(), prospect_id: z.string().uuid(),
  source_url: z.string().url().refine((value) => value.startsWith("https://")).nullable(),
  page_number: z.number().int().positive().nullable(),
  source_label: z.string(), publisher_name: z.string().nullable(),
}));
const ContactRowsSchema = z.array(z.object({
  id: z.string().uuid(), prospect_id: z.string().uuid(), source_id: z.string().uuid(),
  contact_kind: z.enum(["phone", "email", "website"]),
  contact_role: z.enum(["employer", "intermediary", "source"]),
  contact_display_name: z.string().nullable(), value_original: z.string(),
}));
const NeedRowsSchema = z.array(z.object({
  prospect_id: z.string().uuid(), source_id: z.string().uuid(), position_title: z.string(),
  location_text: z.string().nullable(), employment_type: z.string().nullable(),
  deadline_local_text: z.string().nullable(), status: z.string(),
}));
const PermissionRowsSchema = z.array(z.object({
  contact_id: z.string().uuid(),
  channel: z.enum(["email", "phone", "sms"]),
  permission_status: z.enum(["not_established", "pending_confirmation", "confirmed", "withdrawn"]),
}));
type ReadResult = { data: unknown[] | null; error: { message?: string; code?: string } | null; count?: number | null };

function hasCompleteBoundedRows(result: ReadResult): boolean {
  if (result.count === null || result.count === undefined) return false;
  const returnedRows = result.data?.length ?? 0;
  return Number.isSafeInteger(result.count)
    && result.count >= 0
    && result.count <= RELATED_ROW_LIMIT
    && returnedRows === result.count;
}

type ReadBuilder = {
  in(column: string, values: string[]): ReadBuilder;
  order(column: string, options?: { ascending?: boolean }): ReadBuilder;
  range(from: number, to: number): PromiseLike<ReadResult>;
};
type ReadTable = { select(columns: string, options?: { count?: "exact" }): ReadBuilder };
type OutreachCrmReader = { from(table: string): ReadTable };

/** Admin-only CRM page. Queries are bounded and related rows are scoped to visible prospects. */
export async function getOutreachProspects(requestedPage = 1): Promise<OutreachProspectsResult> {
  await requirePlatformRole("platform_admin");
  const mfa = await getPlatformAdminMfaStatus();
  if (!mfa.aal2) throw new Error("A current administrator MFA verification is required.");

  const page = Number.isSafeInteger(requestedPage) && requestedPage > 0 ? Math.min(requestedPage, 100000) : 1;
  const reader = (await createSupabaseServerClient()) as unknown as OutreachCrmReader;
  const start = (page - 1) * PAGE_SIZE;
  const prospectResult = await reader.from("outreach_prospects")
    .select("id,identity_key,prospect_type,display_name,status")
    .order("identity_key", { ascending: true })
    .range(start, start + PAGE_SIZE);

  if (prospectResult.error) {
    console.error("Outreach CRM prospect page read failed.", { code: prospectResult.error.code ?? "unknown" });
    return { available: false, prospects: [], page, hasNextPage: false };
  }
  const parsedProspects = ProspectRowsSchema.safeParse(prospectResult.data ?? []);
  if (!parsedProspects.success) {
    console.error("Outreach CRM returned an unexpected prospect data shape.");
    return { available: false, prospects: [], page, hasNextPage: false };
  }
  const hasNextPage = parsedProspects.data.length > PAGE_SIZE;
  const visibleProspects = parsedProspects.data.slice(0, PAGE_SIZE);
  const prospectIds = visibleProspects.map((row) => row.id);
  if (prospectIds.length === 0) return { available: true, prospects: [], page, hasNextPage: false };

  const [sourceResult, contactResult, needResult] = await Promise.all([
    reader.from("outreach_prospect_sources").select("id,prospect_id,source_url,page_number,source_label,publisher_name", { count: "exact" })
      .in("prospect_id", prospectIds).order("page_number", { ascending: true }).range(0, RELATED_ROW_LIMIT - 1),
    reader.from("outreach_prospect_contacts").select("id,prospect_id,source_id,contact_kind,contact_role,contact_display_name,value_original", { count: "exact" })
      .in("prospect_id", prospectIds).order("created_at", { ascending: true }).range(0, RELATED_ROW_LIMIT - 1),
    reader.from("outreach_prospect_job_needs").select("prospect_id,source_id,position_title,location_text,employment_type,deadline_local_text,status", { count: "exact" })
      .in("prospect_id", prospectIds).order("position_title", { ascending: true }).range(0, RELATED_ROW_LIMIT - 1),
  ]);
  const errors = [sourceResult.error, contactResult.error, needResult.error].filter(Boolean);
  if (errors.length) {
    console.error("Outreach CRM related-row read failed.", { codes: errors.map((e) => e?.code ?? "unknown") });
    return { available: false, prospects: [], page, hasNextPage: false };
  }
  if ([sourceResult, contactResult, needResult].some(
    (result) => !hasCompleteBoundedRows(result),
  )) {
    // PostgREST may cap the returned array at max_rows (commonly 1,000).
    // Exact count is required so a larger relation cannot be silently truncated.
    console.error("Outreach CRM related-row count is missing or exceeds the supported row limit.");
    return { available: false, prospects: [], page, hasNextPage: false };
  }
  const sources = SourceRowsSchema.safeParse(sourceResult.data ?? []);
  const contacts = ContactRowsSchema.safeParse(contactResult.data ?? []);
  const needs = NeedRowsSchema.safeParse(needResult.data ?? []);
  if (!sources.success || !contacts.success || !needs.success) {
    console.error("Outreach CRM returned an unexpected related-row data shape.");
    return { available: false, prospects: [], page, hasNextPage: false };
  }

  const sourceById = new Map(sources.data.map((row) => [row.id, row]));
  if (
    contacts.data.some((row) => !sourceById.has(row.source_id)) ||
    needs.data.some((row) => !sourceById.has(row.source_id))
  ) {
    console.error("Outreach CRM fact is missing its source reference.");
    return { available: false, prospects: [], page, hasNextPage: false };
  }

  const contactIds = contacts.data.map((row) => row.id);
  let permissionRows: z.infer<typeof PermissionRowsSchema> = [];
  if (contactIds.length) {
    const result = await reader.from("outreach_contact_permissions").select("contact_id,channel,permission_status", { count: "exact" })
      .in("contact_id", contactIds).order("created_at", { ascending: true }).range(0, RELATED_ROW_LIMIT - 1);
    if (result.error) {
      console.error("Outreach CRM permission read failed.", { code: result.error.code ?? "unknown" });
      return { available: false, prospects: [], page, hasNextPage: false };
    }
    if (!hasCompleteBoundedRows(result)) {
      console.error("Outreach CRM permission count is missing or exceeds the supported row limit.");
      return { available: false, prospects: [], page, hasNextPage: false };
    }
    const parsed = PermissionRowsSchema.safeParse(result.data ?? []);
    if (!parsed.success) {
      console.error("Outreach CRM returned an unexpected permission data shape.");
      return { available: false, prospects: [], page, hasNextPage: false };
    }
    permissionRows = parsed.data;
  }
  const permissionByContact = new Map<string, Map<"email" | "phone" | "sms", "not_established" | "pending_confirmation" | "confirmed" | "withdrawn">>();
  for (const row of permissionRows) {
    const byChannel = permissionByContact.get(row.contact_id)
      ?? new Map<"email" | "phone" | "sms", "not_established" | "pending_confirmation" | "confirmed" | "withdrawn">();
    byChannel.set(row.channel, row.permission_status);
    permissionByContact.set(row.contact_id, byChannel);
  }

  return {
    available: true, page, hasNextPage,
    prospects: visibleProspects.map((prospect) => ({
      id: prospect.id, identityKey: prospect.identity_key, displayName: prospect.display_name,
      prospectType: prospect.prospect_type, status: prospect.status,
      sources: sources.data.filter((row) => row.prospect_id === prospect.id).map((row) => ({
        id: row.id, pageNumber: row.page_number, sourceLabel: row.source_label,
        publisherName: row.publisher_name, sourceUrl: row.source_url,
      })),
      contacts: contacts.data.filter((row) => row.prospect_id === prospect.id).map((row) => {
        const channels = row.contact_kind === "email"
          ? (["email"] as const)
          : row.contact_kind === "phone"
            ? (["phone", "sms"] as const)
            : [];
        const byChannel = permissionByContact.get(row.id);
        return {
          id: row.id, kind: row.contact_kind, role: row.contact_role,
          displayName: row.contact_display_name, value: row.value_original,
          sourceLabel: sourceById.get(row.source_id)!.source_label,
          sourceUrl: sourceById.get(row.source_id)!.source_url,
          permissions: channels.map((channel) => ({
            channel,
            status: byChannel?.get(channel) ?? "not_established",
          })),
        };
      }),
      jobNeeds: needs.data.filter((row) => row.prospect_id === prospect.id).map((row) => ({
        positionTitle: row.position_title, locationText: row.location_text,
        employmentType: row.employment_type, deadlineLocalText: row.deadline_local_text, status: row.status,
        sourceLabel: sourceById.get(row.source_id)!.source_label,
        sourceUrl: sourceById.get(row.source_id)!.source_url,
      })),
    })),
  };
}
