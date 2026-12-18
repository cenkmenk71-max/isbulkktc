export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type PlatformRole = "platform_admin" | "billing_admin";
export type AccountType = "candidate" | "employer";
export type AccountTypeStatus = "active" | "suspended";
export type CompanyRole = "owner" | "recruiter" | "billing" | "viewer";
export type CompanyVerificationStatus = "pending" | "verified" | "rejected" | "suspended";
export type MembershipStatus = "active" | "pending" | "suspended";
export type CompanyProfileSubmissionStatus = "pending" | "approved" | "rejected";
export type CandidateJobType =
  | "full_time"
  | "part_time"
  | "contract"
  | "temporary"
  | "internship"
  | "freelance"
  | "unspecified";
export type CandidateWorkplaceMode = "on_site" | "hybrid" | "remote" | "unspecified";
export type OrderStatus =
  | "awaiting_transfer"
  | "payment_submitted"
  | "payment_under_review"
  | "paid"
  | "rejected"
  | "expired"
  | "cancelled"
  | "refund_pending"
  | "refunded";
export type PaymentSubmissionStatus =
  | "submitted"
  | "under_review"
  | "accepted"
  | "rejected"
  | "needs_more_information";
export type ReconciliationDecision = "accepted" | "rejected";
export type CreditEntryType =
  | "purchase_grant"
  | "job_consume"
  | "job_refund"
  | "manual_adjustment"
  | "expiry"
  | "reversal";

type Table<Row, Insert, Update> = {
  Row: Row;
  Insert: Insert;
  Update: Update;
  Relationships: [];
};

export type Database = {
  __InternalSupabase: {
    PostgrestVersion: "14.5.0";
  };
  public: {
    Tables: {
      profiles: Table<
        {
          id: string;
          display_name: string;
          locale: string;
          status: string;
          account_audience: string | null;
          avatar_url: string | null;
          given_name: string | null;
          family_name: string | null;
          created_at: string;
          updated_at: string;
        },
        {
          id: string;
          display_name?: string;
          locale?: string;
          status?: never;
          account_audience?: string | null;
          avatar_url?: string | null;
          given_name?: string | null;
          family_name?: string | null;
          created_at?: never;
          updated_at?: never;
        },
        {
          display_name?: string;
          locale?: string;
          account_audience?: string | null;
          id?: never;
          status?: never;
          avatar_url?: string | null;
          given_name?: string | null;
          family_name?: string | null;
          created_at?: never;
          updated_at?: never;
        }
      >;
      user_account_types: Table<
        {
          user_id: string;
          account_type: AccountType;
          status: AccountTypeStatus;
          source: string;
          created_by: string | null;
          updated_by: string | null;
          created_at: string;
          updated_at: string;
        },
        never,
        never
      >;
      user_roles: Table<
        {
          user_id: string;
          role: PlatformRole;
          granted_by: string | null;
          created_at: string;
        },
        {
          user_id: string;
          role: PlatformRole;
          granted_by?: string | null;
          created_at?: never;
        },
        never
      >;
      candidate_profiles: Table<
        {
          user_id: string;
          headline: string | null;
          location: string | null;
          skills: string[];
          experience: Json;
          education: Json;
          languages: Json;
          certifications: Json;
          summary: string | null;
          links: Json;
          cv_full_text: string | null;
          phone: string | null;
          job_type_preference: CandidateJobType[];
          workplace_mode_preference: CandidateWorkplaceMode[];
          salary_expectation: string | null;
          availability: string | null;
          visibility: string;
          talent_pool_consent_at: string | null;
          talent_pool_consent_version: string | null;
          talent_pool_consent_withdrawn_at: string | null;
          created_at: string;
          updated_at: string;
        },
        {
          user_id: string;
          headline?: string | null;
          location?: string | null;
          skills?: string[];
          experience?: Json;
          education?: Json;
          languages?: Json;
          certifications?: Json;
          summary?: string | null;
          links?: Json;
          cv_full_text?: string | null;
          phone?: string | null;
          job_type_preference?: CandidateJobType[];
          workplace_mode_preference?: CandidateWorkplaceMode[];
          salary_expectation?: string | null;
          availability?: string | null;
          visibility?: never;
          talent_pool_consent_at?: never;
          talent_pool_consent_version?: never;
          talent_pool_consent_withdrawn_at?: never;
          created_at?: never;
          updated_at?: never;
        },
        {
          headline?: string | null;
          location?: string | null;
          skills?: string[];
          experience?: Json;
          education?: Json;
          languages?: Json;
          certifications?: Json;
          summary?: string | null;
          links?: Json;
          cv_full_text?: string | null;
          phone?: string | null;
          job_type_preference?: CandidateJobType[];
          workplace_mode_preference?: CandidateWorkplaceMode[];
          salary_expectation?: string | null;
          availability?: string | null;
          visibility?: never;
          talent_pool_consent_at?: never;
          talent_pool_consent_version?: never;
          talent_pool_consent_withdrawn_at?: never;
          user_id?: never;
          created_at?: never;
          updated_at?: never;
        }
      >;
      talent_pool_entries: Table<
        {
          id: string;
          email: string;
          full_name: string;
          phone: string | null;
          headline: string | null;
          location: string | null;
          summary: string | null;
          skills: string[];
          experience: Json;
          education: Json;
          languages: Json;
          certifications: Json;
          links: Json;
          source: string;
          source_ref: string | null;
          is_searchable: boolean;
          consent_confirmed_at: string | null;
          consent_confirmed_by: string | null;
          consent_confirmed_version: string | null;
          created_at: string;
          updated_at: string;
        },
        {
          email: string;
          full_name: string;
          phone?: string | null;
          headline?: string | null;
          location?: string | null;
          summary?: string | null;
          skills?: string[];
          experience?: Json;
          education?: Json;
          languages?: Json;
          certifications?: Json;
          links?: Json;
          source?: string;
          source_ref?: string | null;
          is_searchable?: boolean;
          consent_confirmed_at?: never;
          consent_confirmed_by?: never;
          consent_confirmed_version?: never;
          created_at?: never;
          updated_at?: never;
        },
        {
          phone?: string | null;
          headline?: string | null;
          location?: string | null;
          summary?: string | null;
          skills?: string[];
          experience?: Json;
          education?: Json;
          languages?: Json;
          certifications?: Json;
          links?: Json;
          source?: string;
          source_ref?: string | null;
          is_searchable?: boolean;
          consent_confirmed_at?: never;
          consent_confirmed_by?: never;
          consent_confirmed_version?: never;
          id?: never;
          email?: never;
          full_name?: never;
          created_at?: never;
          updated_at?: never;
        }
      >;
      companies: Table<
        {
          id: string;
          name: string;
          slug: string;
          verification_status: CompanyVerificationStatus;
          profile_description: string;
          categories: string[];
          website: string | null;
          phone: string | null;
          public_email: string | null;
          address: string | null;
          municipality: string | null;
          directory_entry_id: string | null;
          directory_location_index: number | null;
          source_profile_url: string | null;
          logo_url: string | null;
          verified_logo_url: string | null;
          created_at: string;
          updated_at: string;
        },
        {
          id?: string;
          name: string;
          slug: string;
          verification_status?: never;
          verified_logo_url?: never;
          created_at?: never;
          updated_at?: never;
        },
        never
      >;
      company_members: Table<
        {
          company_id: string;
          user_id: string;
          membership_role: CompanyRole;
          status: MembershipStatus;
          invited_by: string | null;
          created_at: string;
        },
        {
          company_id: string;
          user_id: string;
          membership_role: CompanyRole;
          status?: never;
          invited_by?: string | null;
          created_at?: never;
        },
        never
      >;
      audit_logs: Table<
        {
          id: string;
          actor_id: string | null;
          action: string;
          resource_type: string;
          resource_id: string | null;
          metadata_redacted: Json;
          created_at: string;
        },
        never,
        never
      >;
      company_profile_submissions: Table<
        {
          id: string;
          company_id: string;
          submitted_by: string;
          company_name: string;
          profile_description: string;
          categories: string[];
          website: string | null;
          phone: string | null;
          public_email: string | null;
          address: string | null;
          municipality: string | null;
          directory_entry_id: string | null;
          directory_location_index: number | null;
          status: CompanyProfileSubmissionStatus;
          review_note: string | null;
          reviewed_by: string | null;
          reviewed_at: string | null;
          created_at: string;
          updated_at: string;
        },
        {
          id?: string;
          company_id: string;
          submitted_by: string;
          company_name: string;
          profile_description?: string;
          categories?: string[];
          website?: string | null;
          phone?: string | null;
          public_email?: string | null;
          address?: string | null;
          municipality?: string | null;
          directory_entry_id?: string | null;
          directory_location_index?: number | null;
          status?: never;
          review_note?: never;
          reviewed_by?: never;
          reviewed_at?: never;
          created_at?: never;
          updated_at?: never;
        },
        {
          company_name?: string;
          profile_description?: string;
          categories?: string[];
          website?: string | null;
          phone?: string | null;
          public_email?: string | null;
          address?: string | null;
          municipality?: string | null;
          directory_entry_id?: string | null;
          directory_location_index?: number | null;
          id?: never;
          company_id?: never;
          submitted_by?: never;
          status?: never;
          review_note?: never;
          reviewed_by?: never;
          reviewed_at?: never;
          created_at?: never;
          updated_at?: never;
        }
      >;
      company_directory_overrides: Table<
        {
          directory_entry_id: string;
          directory_location_index: number;
          company_name: string;
          profile_description: string;
          categories: string[];
          website: string | null;
          phone: string | null;
          public_email: string | null;
          address: string | null;
          municipality: string | null;
          updated_at: string;
        },
        never,
        never
      >;
      payment_confirmations: Table<
        {
          id: string;
          company_id: string;
          package_id: string;
          amount: number;
          currency: string;
          reference_code: string | null;
          request_reference: string;
          requested_by: string | null;
          duration_days: number;
          package_code_snapshot: string;
          package_name_snapshot: string;
          max_active_jobs_snapshot: number;
          status: string;
          reviewed_by: string | null;
          reviewed_at: string | null;
          bank_reference_normalized: string | null;
          review_note: string | null;
          payment_instruction_version_id: string | null;
          transfer_sender_name: string | null;
          transfer_reference: string | null;
          transfer_transferred_at: string | null;
          transfer_submitted_at: string | null;
          transfer_submitted_by: string | null;
          requested_at: string;
          created_at: string;
        },
        never,
        never
      >;
      job_packages: Table<
        {
          id: string;
          code: string;
          display_name: string;
          description: string;
          max_active_jobs: number;
          job_duration_days: number;
          is_active: boolean;
          created_at: string;
          updated_at: string;
        },
        never,
        never
      >;
      company_job_package_assignments: Table<
        {
          id: string;
          company_id: string;
          package_id: string;
          max_active_jobs_snapshot: number;
          job_duration_days_snapshot: number;
          assigned_by: string;
          starts_at: string;
          expires_at: string | null;
          revoked_at: string | null;
          created_at: string;
        },
        never,
        never
      >;
      jobs: Table<
        {
          id: string;
          company_id: string;
          created_by: string | null;
          title: string;
          slug: string;
          summary: string;
          description: string;
          requirements: string;
          responsibilities: string;
          job_type: string;
          workplace_mode: string;
          district: string | null;
          work_location_address: string | null;
          application_contact_name: string | null;
          application_contact_phone: string | null;
          application_contact_email: string | null;
          application_url: string | null;
          application_instructions: string | null;
          status: string;
          moderation_note: string | null;
          reviewed_by: string | null;
          reviewed_at: string | null;
          published_at: string | null;
          expires_at: string | null;
          publication_source: string;
          search_vector: string;
          created_at: string;
          updated_at: string;
        },
        {
          id?: string;
          company_id: string;
          created_by?: string;
          title: string;
          slug: string;
          summary: string;
          description: string;
          requirements?: string;
          responsibilities?: string;
          job_type: string;
          workplace_mode: string;
          district?: string | null;
          work_location_address?: string | null;
          application_contact_name?: string | null;
          application_contact_phone?: string | null;
          application_contact_email?: string | null;
          application_url?: string | null;
          application_instructions?: string | null;
          status?: never;
          moderation_note?: never;
          reviewed_by?: never;
          reviewed_at?: never;
          published_at?: never;
          expires_at?: never;
          publication_source?: never;
          search_vector?: never;
          created_at?: never;
          updated_at?: never;
        },
        {
          title?: string;
          slug?: string;
          summary?: string;
          description?: string;
          requirements?: string;
          responsibilities?: string;
          job_type?: string;
          workplace_mode?: string;
          district?: string | null;
          work_location_address?: string | null;
          application_contact_name?: string | null;
          application_contact_phone?: string | null;
          application_contact_email?: string | null;
          application_url?: string | null;
          application_instructions?: string | null;
          id?: never;
          company_id?: never;
          created_by?: never;
          status?: never;
          moderation_note?: never;
          reviewed_by?: never;
          reviewed_at?: never;
          published_at?: never;
          expires_at?: never;
          publication_source?: never;
          search_vector?: never;
          created_at?: never;
          updated_at?: never;
        }
      >;
      job_match_notifications: Table<
        {
          id: string;
          user_id: string;
          job_id: string;
          match_score: number;
          created_at: string;
          read_at: string | null;
          email_sent_at: string | null;
        },
        {
          user_id: string;
          job_id: string;
          match_score: number;
          id?: never;
          created_at?: never;
          read_at?: never;
          email_sent_at?: never;
        },
        {
          read_at?: string | null;
          id?: never;
          user_id?: never;
          job_id?: never;
          match_score?: never;
          created_at?: never;
          email_sent_at?: never;
        }
      >;
      job_match_email_outbox: Table<
        {
          id: string;
          notification_id: string;
          attempt_count: number;
          next_attempt_at: string;
          claimed_at: string | null;
          sent_at: string | null;
          provider_message_id: string | null;
          last_error_code: string | null;
          created_at: string;
        },
        {
          notification_id: string;
          id?: never;
          attempt_count?: never;
          next_attempt_at?: never;
          claimed_at?: never;
          sent_at?: never;
          provider_message_id?: never;
          last_error_code?: never;
          created_at?: never;
        },
        never
      >;
      applications: Table<
        {
          id: string;
          job_id: string;
          candidate_id: string;
          cover_letter: string;
          status: string;
          reviewed_by: string | null;
          reviewed_at: string | null;
          first_viewed_at: string | null;
          first_viewed_by: string | null;
          resume_id: string | null;
          created_at: string;
          updated_at: string;
        },
        never,
        never
      >;
      // Web Push rows are capability storage, not user data: every read and
      // write goes through a `security definer` RPC bound to `auth.uid()`, so
      // there is no client-side INSERT/UPDATE shape to model here.
      push_subscriptions: Table<
        {
          id: string;
          user_id: string;
          endpoint: string;
          p256dh: string;
          auth_key: string;
          user_agent: string | null;
          locale: string;
          created_at: string;
          updated_at: string;
          last_success_at: string | null;
          last_failure_at: string | null;
          failure_count: number;
          revoked_at: string | null;
        },
        never,
        never
      >;
      push_notification_preferences: Table<
        {
          user_id: string;
          application_updates: boolean;
          job_alerts: boolean;
          employer_applications: boolean;
          messages: boolean;
          marketing: boolean;
          updated_at: string;
        },
        never,
        never
      >;
      resumes: Table<
        {
          id: string;
          candidate_id: string;
          storage_path: string;
          original_filename: string;
          file_size_bytes: number;
          mime_type: string;
          page_count: number | null;
          status: "uploaded" | "processing" | "parsed" | "failed" | "deleted";
          retention_until: string;
          parsed_data: Json | null;
          created_at: string;
          updated_at: string;
        },
        never,
        never
      >;
      resume_versions: Table<
        {
          id: string;
          resume_id: string;
          version: number;
          structured_data: Json;
          created_at: string;
        },
        never,
        never
      >;
      saved_jobs: Table<
        { user_id: string; job_id: string; created_at: string },
        { user_id: string; job_id: string; created_at?: never },
        never
      >;
      conversations: Table<
        {
          id: string;
          subject: string | null;
          status: "active" | "archived" | "closed";
          created_at: string;
          updated_at: string;
        },
        never,
        never
      >;
      conversation_members: Table<
        {
          conversation_id: string;
          user_id: string;
          role: "owner" | "member";
          joined_at: string;
          left_at: string | null;
        },
        never,
        never
      >;
      messages: Table<
        {
          id: string;
          conversation_id: string;
          sender_id: string;
          body: string;
          message_type: "text" | "system" | "file";
          metadata: Json;
          created_at: string;
        },
        {
          conversation_id: string;
          sender_id: string;
          body: string;
          message_type?: "text" | "system" | "file";
          metadata?: Json;
        },
        never
      >;
      integration_sync_runs: Table<
        {
          id: string;
          integration: "ministry_jobs" | "ministry_companies" | "external_api";
          status: "running" | "completed" | "failed" | "partial";
          started_at: string;
          finished_at: string | null;
          records_processed: number;
          records_succeeded: number;
          records_failed: number;
          error_summary: string | null;
          metadata: Json;
        },
        never,
        never
      >;
      payment_instruction_versions: Table<
        {
          id: string;
          beneficiary_name: string;
          bank_name: string;
          iban_restricted_value: string;
          currency: string;
          instructions: string | null;
          active_from: string;
          active_to: string | null;
          created_by: string;
          created_at: string;
        },
        never,
        never
      >;
      orders: Table<
        {
          id: string;
          company_id: string;
          status: OrderStatus;
          total_minor: number;
          currency: string;
          reference_code: string;
          package_snapshot: Json;
          payment_instructions_version_id: string;
          expires_at: string;
          created_at: string;
          updated_at: string;
        },
        never,
        never
      >;
      payment_submissions: Table<
        {
          id: string;
          order_id: string;
          submitted_by: string;
          sender_name: string;
          transfer_reference: string;
          amount_minor: number;
          currency: string;
          transferred_at: string;
          receipt_storage_path: string | null;
          status: PaymentSubmissionStatus;
          created_at: string;
          updated_at: string;
        },
        never,
        never
      >;
      payment_reconciliations: Table<
        {
          id: string;
          order_id: string;
          submission_id: string;
          reviewed_by: string;
          decision: ReconciliationDecision;
          bank_reference_normalized: string;
          notes: string | null;
          reviewed_at: string;
        },
        never,
        never
      >;
      credit_accounts: Table<
        { company_id: string; available_balance: number; updated_at: string },
        never,
        never
      >;
      credit_ledger_entries: Table<
        {
          id: string;
          company_id: string;
          order_id: string | null;
          job_id: string | null;
          entry_type: CreditEntryType;
          quantity_delta: number;
          idempotency_key: string;
          actor_id: string;
          reason: string;
          created_at: string;
        },
        never,
        never
      >;
      outbox_events: Table<
        {
          id: string;
          event_type: string;
          aggregate_id: string;
          payload_minimal: Json;
          created_at: string;
          published_at: string | null;
        },
        never,
        never
      >;
      application_contact_shares: Table<
        {
          application_id: string;
          candidate_id: string;
          email: string;
          shared_at: string;
        },
        {
          application_id: string;
          candidate_id: string;
          email: string;
          shared_at?: string;
        },
        never
      >;
      application_events: Table<
        {
          id: string;
          application_id: string;
          event_type: string;
          actor_id: string | null;
          from_status: string | null;
          to_status: string | null;
          created_at: string;
        },
        {
          id?: string;
          application_id: string;
          event_type: string;
          actor_id?: string | null;
          from_status?: string | null;
          to_status?: string | null;
          created_at?: string;
        },
        never
      >;
      feedback_submissions: Table<
        {
          id: string;
          user_id: string | null;
          name: string | null;
          email: string | null;
          category: string;
          rating: number | null;
          message: string;
          locale: string;
          status: string;
          created_at: string;
        },
        {
          id?: string;
          user_id?: string | null;
          name?: string | null;
          email?: string | null;
          category: string;
          rating?: number | null;
          message: string;
          locale?: string;
          status?: string;
          created_at?: string;
        },
        never
      >;
      job_source_imports: Table<
        {
          job_id: string;
          source: string;
          source_job_id: string;
          source_published_at: string;
          source_expires_at: string;
          imported_at: string;
        },
        {
          job_id: string;
          source: string;
          source_job_id: string;
          source_published_at: string;
          source_expires_at: string;
          imported_at?: string;
        },
        never
      >;
      listing_plans: Table<
        {
          code: string;
          audience: string;
          name: string;
          blurb: string;
          features: string[];
          color: string;
          listing_count: number;
          price_1: number;
          price_7: number;
          price_30: number;
          is_active: boolean;
          sort_order: number;
          created_at: string;
          updated_at: string;
        },
        {
          code: string;
          audience: string;
          name: string;
          blurb?: string;
          features?: string[];
          color?: string;
          listing_count?: number;
          price_1?: number;
          price_7?: number;
          price_30?: number;
          is_active?: boolean;
          sort_order?: number;
          created_at?: string;
          updated_at?: string;
        },
        never
      >;
      notification_email_outbox: Table<
        {
          id: string;
          notification_id: string;
          attempt_count: number;
          next_attempt_at: string;
          claimed_at: string | null;
          sent_at: string | null;
          provider_message_id: string | null;
          last_error_code: string | null;
          created_at: string;
        },
        {
          id?: string;
          notification_id: string;
          attempt_count?: number;
          next_attempt_at?: string;
          claimed_at?: string | null;
          sent_at?: string | null;
          provider_message_id?: string | null;
          last_error_code?: string | null;
          created_at?: string;
        },
        never
      >;
      notifications: Table<
        {
          id: string;
          user_id: string;
          application_event_id: string;
          created_at: string;
          read_at: string | null;
        },
        {
          id?: string;
          user_id: string;
          application_event_id: string;
          created_at?: string;
          read_at?: string | null;
        },
        {
          read_at?: string | null;
        }
      >;
      sales_leads: Table<
        {
          id: string;
          company_name: string | null;
          contact_name: string | null;
          email: string;
          phone: string | null;
          plan: string | null;
          duration_days: number | null;
          note: string | null;
          locale: string;
          status: string;
          created_at: string;
        },
        {
          id?: string;
          company_name?: string | null;
          contact_name?: string | null;
          email: string;
          phone?: string | null;
          plan?: string | null;
          duration_days?: number | null;
          note?: string | null;
          locale?: string;
          status?: string;
          created_at?: string;
        },
        never
      >;
      site_content: Table<
        {
          content_key: string;
          locale: string;
          document: Json;
          updated_at: string;
          updated_by: string | null;
        },
        {
          content_key: string;
          locale: string;
          document?: Json;
          updated_at?: string;
          updated_by?: string | null;
        },
        never
      >;
      support_messages: Table<
        {
          id: string;
          thread_id: string;
          author_role: string;
          author_id: string | null;
          body: string;
          created_at: string;
        },
        {
          id?: string;
          thread_id: string;
          author_role: string;
          author_id?: string | null;
          body: string;
          created_at?: string;
        },
        never
      >;
      support_threads: Table<
        {
          id: string;
          public_ref: string;
          user_id: string | null;
          visitor_name: string | null;
          visitor_email: string | null;
          subject: string;
          locale: string;
          status: string;
          last_message_at: string;
          created_at: string;
        },
        {
          id?: string;
          public_ref: string;
          user_id?: string | null;
          visitor_name?: string | null;
          visitor_email?: string | null;
          subject?: string;
          locale?: string;
          status?: string;
          last_message_at?: string;
          created_at?: string;
        },
        never
      >;
    };
    Views: Record<string, never>;
    Functions: {
      get_my_candidate_job_email_preference: {
        Args: Record<PropertyKey, never>;
        Returns: {
          enabled: boolean;
          consent_at: string | null;
          consent_version: string | null;
          withdrawn_at: string | null;
        }[];
      };
      set_my_candidate_job_email_preference: {
        Args: { _enabled: boolean };
        Returns: {
          enabled: boolean;
          consent_at: string | null;
          consent_version: string | null;
          withdrawn_at: string | null;
        }[];
      };
      list_candidate_job_announcement_recipients: {
        Args: { _after: string | null; _batch_size: number };
        Returns: {
          user_id: string;
          email: string;
          display_name: string | null;
          locale: string | null;
          marketing_consent: boolean;
          marketing_consent_at: string | null;
          marketing_consent_version: string | null;
        }[];
      };
      replace_source_job_catalogue: {
        Args: { _companies: Json; _jobs: Json; _snapshots: Json };
        Returns: Json;
      };
      create_company: {
        Args: { company_name: string; company_slug: string };
        Returns: string;
      };
      sync_oauth_profile: {
        Args: Record<PropertyKey, never>;
        Returns: undefined;
      };
      activate_user_account_type: {
        Args: { _account_type: AccountType };
        Returns: undefined;
      };
      admin_list_user_account_types: {
        Args: {
          _search?: string | null;
          _filter?: string;
          _limit?: number;
          _offset?: number;
        };
        Returns: Json;
      };
      admin_set_user_account_type: {
        Args: {
          _user_id: string;
          _account_type: AccountType;
          _enabled: boolean;
        };
        Returns: undefined;
      };
      has_selected_candidate_workspace: {
        Args: Record<PropertyKey, never>;
        Returns: boolean;
      };
      has_selected_employer_workspace: {
        Args: Record<PropertyKey, never>;
        Returns: boolean;
      };
      has_platform_role: {
        Args: { _role: PlatformRole };
        Returns: boolean;
      };
      admin_list_job_packages: {
        Args: Record<PropertyKey, never>;
        Returns: {
          id: string;
          code: string;
          display_name: string;
          description: string;
          max_active_jobs: number;
          job_duration_days: number;
          is_active: boolean;
          created_at: string;
          updated_at: string;
        }[];
      };
      admin_delete_company: {
        Args: { _company_id: string };
        Returns: undefined;
      };
      admin_publish_approved_job: {
        Args: { _job_id: string };
        Returns: undefined;
      };
      admin_get_job_moderation_context: {
        Args: { _job_ids: string[] };
        Returns: {
          job_id: string;
          creator_display_name: string | null;
          company_verification_status: string;
        }[];
      };
      admin_list_company_verifications: {
        Args: Record<PropertyKey, never>;
        Returns: {
          id: string;
          name: string;
          slug: string;
          verification_status: CompanyVerificationStatus;
          website: string | null;
          phone: string | null;
          public_email: string | null;
          address: string | null;
          municipality: string | null;
          created_at: string;
        }[];
      };
      admin_list_company_records_page: {
        Args: {
          _search?: string | null;
          _status?: string;
          _limit?: number;
          _offset?: number;
        };
        Returns: Json;
      };
      admin_list_unassigned_application_companies: {
        Args: { _search?: string | null; _limit?: number };
        Returns: Json;
      };
      admin_assign_company_owner: {
        Args: { _company_id: string; _employer_email: string };
        Returns: number;
      };
      admin_list_verified_companies: {
        Args: Record<PropertyKey, never>;
        Returns: {
          id: string;
          name: string;
          slug: string;
          package_id: string | null;
          package_code: string | null;
          package_name: string | null;
          max_active_jobs: number | null;
          job_duration_days: number | null;
          active_jobs: number;
          assignment_expires_at: string | null;
        }[];
      };
      is_active_company_member: {
        Args: { _company_id: string; _allowed_roles?: CompanyRole[] | null };
        Returns: boolean;
      };
      review_company_profile_submission: {
        Args: { _submission_id: string; _decision: string; _review_note?: string | null };
        Returns: undefined;
      };
      review_company_verification: {
        Args: { _company_id: string; _decision: "verified" | "rejected" };
        Returns: undefined;
      };
      submit_job_for_review: {
        Args: { _job_id: string };
        Returns: undefined;
      };
      review_job: {
        Args: { _job_id: string; _decision: string; _review_note?: string | null };
        Returns: undefined;
      };
      admin_bulk_review_jobs: {
        Args: { _job_ids: string[]; _decision: string; _review_note?: string | null };
        Returns: number;
      };
      admin_bulk_delete_pending_jobs: {
        Args: { _job_ids: string[] };
        Returns: number;
      };
      admin_bulk_create_jobs: {
        Args: { _jobs: Json };
        Returns: number;
      };
      admin_list_application_delivery_jobs: {
        Args: { _limit?: number };
        Returns: Json;
      };
      admin_update_job_application_contact: {
        Args: {
          _job_id: string;
          _recipient_email?: string | null;
          _recipient_whatsapp_phone?: string | null;
          _whatsapp_opt_in?: boolean;
        };
        Returns: Json;
      };
      claim_direct_application_email_outbox: {
        Args: { _batch_size?: number };
        Returns: {
          outbox_id: string;
          application_id: string;
          recipient_email: string;
          candidate_name: string;
          job_title: string;
          company_name: string;
          cover_letter: string;
          resume_storage_path: string;
          resume_filename: string;
          resume_mime_type: string;
          resume_file_size_bytes: number;
        }[];
      };
      finish_direct_application_email: {
        Args: { _outbox_id: string; _provider_message_id: string | null; _error_code?: string | null };
        Returns: undefined;
      };
      record_application_email_delivery_event: {
        Args: { _provider_message_id: string; _event_type: string };
        Returns: number;
      };
      claim_direct_application_whatsapp_outbox: {
        Args: { _batch_size?: number };
        Returns: {
          outbox_id: string;
          application_id: string;
          recipient_phone: string;
          candidate_name: string;
          job_title: string;
          company_name: string;
          cover_letter: string;
          resume_storage_path: string;
          resume_filename: string;
          resume_mime_type: string;
          resume_file_size_bytes: number;
        }[];
      };
      finish_direct_application_whatsapp: {
        Args: {
          _outbox_id: string;
          _provider_message_id: string | null;
          _error_code?: string | null;
        };
        Returns: boolean;
      };
      record_application_whatsapp_delivery_event: {
        Args: { _provider_message_id: string | null; _event_type: string; _outbox_id?: string | null };
        Returns: number;
      };
      attach_resume_to_application: {
        Args: { _application_id: string; _resume_id: string };
        Returns: boolean;
      };
      apply_to_job: {
        Args: {
          _job_id: string;
          _cover_letter: string;
          _share_contact_email: boolean;
          _resume_id: string;
          _allow_whatsapp_delivery: boolean;
        };
        Returns: string;
      };
      mark_application_viewed: {
        Args: { _application_id: string };
        Returns: string;
      };
      get_application_contact_email: {
        Args: { _application_id: string };
        Returns: string;
      };
      get_candidate_contact: {
        Args: { _company_id: string; _user_id: string };
        Returns: {
          email: string | null;
          phone: string | null;
        }[];
      };
      get_external_candidate_contact: {
        Args: { _company_id: string; _entry_id: string };
        Returns: {
          email: string | null;
          phone: string | null;
        }[];
      };
      list_company_talent_pool: {
        Args: {
          _company_id: string;
          _search?: string | null;
          _location?: string | null;
          _skill?: string | null;
          _language?: string | null;
          _education?: string | null;
          _license?: string | null;
          _limit?: number;
          _offset?: number;
        };
        Returns: Json;
      };
      set_candidate_talent_pool_visibility: {
        Args: { _visible: boolean; _consent_confirmed?: boolean };
        Returns: string;
      };
      list_my_applications: {
        Args: Record<PropertyKey, never>;
        Returns: {
          application_id: string;
          job_id: string;
          job_title: string;
          job_slug: string;
          application_status: string;
          submitted_at: string;
          first_viewed_at: string | null;
          resume_id: string | null;
          employer_delivery_status: string;
          whatsapp_delivery_status: string;
        }[];
      };
      list_my_applications_with_whatsapp_handoff: {
        Args: Record<PropertyKey, never>;
        Returns: {
          application_id: string;
          job_id: string;
          job_title: string;
          job_slug: string;
          application_status: string;
          submitted_at: string;
          first_viewed_at: string | null;
          resume_id: string | null;
          employer_delivery_status: string;
          whatsapp_delivery_status: string;
          whatsapp_share_phone: string | null;
        }[];
      };
      list_company_applications: {
        Args: { _company_id: string };
        Returns: {
          application_id: string;
          job_id: string;
          job_title: string;
          candidate_name: string;
          application_status: string;
          submitted_at: string;
          first_viewed_at: string | null;
        }[];
      };
      get_company_application_detail: {
        Args: { _application_id: string };
        Returns: {
          application_id: string;
          job_id: string;
          job_title: string;
          candidate_name: string;
          cover_letter: string;
          application_status: string;
          submitted_at: string;
          first_viewed_at: string | null;
          contact_email: string | null;
        }[];
      };
      list_my_application_notifications: {
        Args: Record<PropertyKey, never>;
        Returns: {
          notification_id: string;
          event_type: string;
          application_id: string;
          job_title: string;
          application_status: string | null;
          created_at: string;
          read_at: string | null;
        }[];
      };
      transition_application: {
        Args: { _application_id: string; _next_status: string };
        Returns: undefined;
      };
      admin_save_job_package: {
        Args: {
          _package_id: string | null;
          _code: string;
          _display_name: string;
          _description: string;
          _max_active_jobs: number;
          _job_duration_days: number;
          _is_active: boolean;
        };
        Returns: string;
      };
      admin_bulk_import_talent_pool: {
        Args: { _entries: Json; _consent_confirmed?: boolean };
        Returns: number;
      };
      admin_assign_company_job_package: {
        Args: {
          _company_id: string;
          _package_id: string;
          _expires_at: string | null;
        };
        Returns: string;
      };
      publish_approved_job: {
        Args: { _job_id: string };
        Returns: undefined;
      };
      get_company_job_entitlements: {
        Args: { _company_id: string };
        Returns: {
          package_id: string;
          package_code: string;
          package_name: string;
          max_active_jobs: number;
          job_duration_days: number;
          active_jobs: number;
          assignment_expires_at: string | null;
        }[];
      };
      search_public_job_previews: {
        Args: {
          _query?: string;
          _district?: string | null;
          _job_type?: string | null;
          _workplace_mode?: string | null;
          _page?: number;
        };
        Returns: {
          job_title: string | null;
          company_name: string | null;
          total_count: number;
        }[];
      };
      search_public_job_companies: {
        Args: Record<PropertyKey, never>;
        Returns: {
          company_name: string;
          company_slug: string;
          active_job_count: number;
          profile_description: string | null;
          categories: string[];
          website: string | null;
          municipality: string | null;
          source_profile_url: string | null;
          logo_url: string | null;
          source_sites: string[];
          source_listing_url: string | null;
        }[];
      };
      search_public_jobs: {
        Args: {
          _query?: string;
          _district?: string | null;
          _job_type?: string | null;
          _workplace_mode?: string | null;
          _page?: number;
        };
        Returns: Json;
      };
      get_public_job_details: {
        Args: { _slug: string };
        Returns: Json;
      };
      get_public_directory_companies: {
        Args: Record<PropertyKey, never>;
        Returns: {
          id: string;
          name: string;
          slug: string;
          verification_status: string;
          profile_description: string | null;
          categories: string[];
          website: string | null;
          municipality: string | null;
          directory_entry_id: string | null;
          directory_location_index: number | null;
          source_profile_url: string | null;
          logo_url: string | null;
          created_at: string;
          updated_at: string;
        }[];
      };
      get_public_directory_overrides: {
        Args: Record<PropertyKey, never>;
        Returns: {
          directory_entry_id: string;
          directory_location_index: number;
          company_name: string;
          profile_description: string | null;
          categories: string[];
          website: string | null;
          municipality: string | null;
          updated_at: string;
        }[];
      };
      submit_feedback: {
        Args: {
          _name: string | null;
          _email: string | null;
          _category: string;
          _rating: number | null;
          _message: string;
          _locale: string;
        };
        Returns: string;
      };
      confirm_sales_lead_marketing_consent: {
        Args: {
          _lead_id: string;
          _consent_version: string;
          _email_hash: string;
        };
        Returns: boolean;
      };
      submit_sales_lead: {
        Args: {
          _company_name: string | null;
          _contact_name: string | null;
          _email: string;
          _phone: string | null;
          _plan: string | null;
          _duration_days: number | null;
          _note: string | null;
          _locale: string;
          _marketing_consent: boolean;
        } | {
          // Temporary production compatibility: the pre-consent migration
          // signature remains deployed until the schema rollout is complete.
          _company_name: string | null;
          _contact_name: string | null;
          _email: string;
          _phone: string | null;
          _plan: string | null;
          _duration_days: number | null;
          _note: string | null;
          _locale: string;
        };
        Returns: string;
      };
      // ---- Live support (migration 20261111120000) ----
      submit_support_message: {
        Args: {
          _name: string | null;
          _email: string | null;
          _subject: string | null;
          _body: string;
          _locale: string;
        };
        Returns: string;
      };
      get_support_thread: {
        Args: { _public_ref: string };
        Returns: {
          id: string;
          public_ref: string;
          subject: string | null;
          status: string;
          locale: string;
          last_message_at: string;
          created_at: string;
          messages: Json;
        }[];
      };
      opt_out_engagement: {
        Args: { _email: string; _reason: string | null };
        Returns: undefined;
      };
      list_engagement_recipients: {
        Args: { _after: string | null; _batch_size: number };
        Returns: {
          user_id: string;
          email: string;
          display_name: string | null;
          locale: string | null;
        }[];
      };
      list_marketing_recipients: {
        Args: { _after: string | null; _batch_size: number };
        Returns: {
          lead_id: string;
          email: string;
          locale: string | null;
        }[];
      };
      mark_marketing_lead_contacted: {
        Args: { _lead_id: string };
        Returns: undefined;
      };
      // ---- Web Push (client RPCs, bound to auth.uid() server-side) ----
      register_push_subscription: {
        Args: {
          _endpoint: string;
          _p256dh: string;
          _auth_key: string;
          _user_agent: string | null;
        };
        Returns: undefined;
      };
      revoke_push_subscription: {
        Args: { _endpoint: string | null };
        Returns: undefined;
      };
      list_my_push_subscriptions: {
        Args: Record<PropertyKey, never>;
        Returns: {
          endpoint: string;
          user_agent: string | null;
          created_at: string;
          last_success_at: string | null;
        }[];
      };
      get_my_push_preferences: {
        Args: Record<PropertyKey, never>;
        Returns: {
          application_updates: boolean;
          job_alerts: boolean;
          employer_applications: boolean;
          messages: boolean;
          marketing: boolean;
        }[];
      };
      set_push_notification_preferences: {
        Args: {
          _application_updates: boolean;
          _job_alerts: boolean;
          _employer_applications: boolean;
          _messages: boolean;
          _marketing: boolean;
        };
        Returns: undefined;
      };
      // ---- Web Push (service_role-only delivery RPCs) ----
      list_push_targets_for_notification: {
        Args: { _user_id: string; _category: string };
        Returns: {
          subscription_id: string;
          endpoint: string;
          p256dh: string;
          auth_key: string;
          locale: string;
        }[];
      };
      claim_application_push_notifications: {
        Args: { _batch_size?: number };
        Returns: {
          notification_id: string;
          user_id: string;
          event_type: string;
          job_title: string;
          application_status: string | null;
          application_id: string;
        }[];
      };
      finish_application_push_notification: {
        Args: { _notification_id: string; _delivered: boolean };
        Returns: undefined;
      };
      record_push_delivery_result: {
        Args: {
          _subscription_id: string;
          _delivered: boolean;
          _permanent_failure: boolean;
        };
        Returns: undefined;
      };
      get_public_site_content: {
        Args: { _locale: string; _keys?: string[] | null };
        Returns: {
          content_key: string;
          locale: string;
          document: Json;
          updated_at: string;
        }[];
      };
      get_public_faq: {
        Args: { _locale: string };
        Returns: {
          id: string;
          question: string;
          answer: string;
          sort_order: number;
        }[];
      };
      get_public_listing_plans: {
        Args: Record<PropertyKey, never>;
        Returns: {
          code: string;
          audience: string;
          name: string;
          blurb: string;
          features: string[];
          color: string;
          listing_count: number | null;
          price_1: number;
          price_7: number;
          price_30: number;
          sort_order: number;
        }[];
      };
      get_public_directory: {
        Args: Record<PropertyKey, never>;
        Returns: {
          directory_entry_id: string;
          name: string;
          categories: string[];
          logo_file: string | null;
          logo_width: number | null;
          logo_height: number | null;
          locations: Json;
        }[];
      };
      admin_list_faq_entries: {
        Args: Record<PropertyKey, never>;
        Returns: {
          id: string;
          locale: string;
          question: string;
          answer: string;
          sort_order: number;
          is_published: boolean;
        }[];
      };
      admin_list_site_content: {
        Args: Record<PropertyKey, never>;
        Returns: {
          content_key: string;
          locale: string;
          document: Json;
          updated_at: string;
        }[];
      };
      admin_list_listing_plans: {
        Args: Record<PropertyKey, never>;
        Returns: {
          code: string;
          audience: string;
          name: string;
          blurb: string;
          features: string[];
          color: string;
          listing_count: number | null;
          price_1: number;
          price_7: number;
          price_30: number;
          is_active: boolean;
          sort_order: number;
          updated_at: string;
        }[];
      };
      admin_upsert_site_content: {
        Args: { _content_key: string; _locale: string; _document: Json };
        Returns: undefined;
      };
      admin_upsert_faq_entry: {
        Args: {
          _id: string | null;
          _locale: string;
          _question: string;
          _answer: string;
          _sort_order: number;
          _is_published: boolean;
        };
        Returns: string;
      };
      admin_delete_faq_entry: {
        Args: { _id: string };
        Returns: undefined;
      };
      admin_upsert_listing_plan: {
        Args: {
          _code: string;
          _audience: string;
          _name: string;
          _blurb: string;
          _features: string[];
          _color: string;
          _listing_count: number | null;
          _price_1: number;
          _price_7: number;
          _price_30: number;
          _is_active: boolean;
          _sort_order: number;
        };
        Returns: undefined;
      };
      admin_upsert_directory_company: {
        Args: {
          _directory_entry_id: string;
          _name: string;
          _categories: string[];
          _logo_file: string | null;
          _logo_domain: string | null;
          _logo_width: number | null;
          _logo_height: number | null;
          _locations: Json;
        };
        Returns: undefined;
      };
      admin_delete_directory_company: {
        Args: { _directory_entry_id: string };
        Returns: undefined;
      };
      create_resume: {
        Args: {
          _candidate_id: string;
          _storage_path: string;
          _original_filename: string;
          _file_size_bytes: number;
          _mime_type: string;
          _page_count?: number | null;
        };
        Returns: string;
      };
      update_resume_status: {
        Args: { _resume_id: string; _status: string; _parsed_data?: Json | null };
        Returns: undefined;
      };
      create_resume_version: {
        Args: { _resume_id: string; _structured_data: Json };
        Returns: string;
      };
      start_conversation: {
        Args: { _participant_ids: string[]; _subject?: string | null };
        Returns: string;
      };
      send_message: {
        Args: {
          _conversation_id: string;
          _body: string;
          _message_type?: string;
          _metadata?: Json;
        };
        Returns: string;
      };
      archive_conversation: {
        Args: { _conversation_id: string };
        Returns: undefined;
      };
      log_integration_sync: {
        Args: {
          _integration: string;
          _status: string;
          _records_processed: number;
          _records_succeeded: number;
          _records_failed: number;
          _error_summary?: string | null;
          _metadata?: Json;
        };
        Returns: string;
      };
      create_order: {
        Args: {
          _company_id: string;
          _listing_plan_code: string;
          _duration_days: number;
        };
        Returns: string;
      };
      submit_package_payment: {
        Args: { _confirmation_id: string; _sender_name: string; _transfer_reference: string; _transferred_at: string; };
        Returns: string;
      };
      create_payment_confirmation: {
        Args: {
          _company_id: string;
          _package_id: string;
          _duration_days: number;
        };
        Returns: string;
      };
      admin_confirm_payment: {
        Args: {
          _confirmation_id: string;
          _bank_reference_normalized: string;
        };
        Returns: undefined;
      };
      admin_reject_payment_confirmation: {
        Args: {
          _confirmation_id: string;
          _review_note: string;
        };
        Returns: undefined;
      };
      submit_payment: {
        Args: {
          _order_id: string;
          _sender_name: string;
          _transfer_reference: string;
          _amount_minor: number;
          _currency: string;
          _transferred_at: string;
          _receipt_storage_path?: string | null;
        };
        Returns: string;
      };
      get_order_payment_instructions: {
        Args: { _order_id: string };
        Returns: {
          beneficiary_name: string;
          bank_name: string;
          iban_restricted_value: string;
          currency: string;
          instructions: string | null;
          reference_code: string;
          total_minor: number;
          expires_at: string;
        }[];
      };
      admin_list_payment_review_queue: {
        Args: Record<PropertyKey, never>;
        Returns: {
          order_id: string;
          submission_id: string;
          company_id: string;
          company_name: string;
          company_slug: string;
          order_status: OrderStatus;
          submission_status: PaymentSubmissionStatus;
          order_total_minor: number;
          order_currency: string;
          order_reference_code: string;
          package_name: string;
          plan_code: string;
          job_credits: number;
          duration_days: number;
          submitted_amount_minor: number;
          submission_currency: string;
          sender_name: string;
          transfer_reference: string;
          transferred_at: string;
          submitted_at: string;
          expires_at: string;
        }[];
      };
      admin_list_payment_instruction_versions: {
        Args: Record<PropertyKey, never>;
        Returns: {
          id: string;
          beneficiary_name: string;
          bank_name: string;
          iban_restricted_value: string;
          currency: string;
          instructions: string | null;
          active_from: string;
          active_to: string | null;
          created_by: string;
          created_at: string;
          is_active: boolean;
        }[];
      };
      admin_save_payment_instructions: {
        Args: {
          _beneficiary_name: string;
          _bank_name: string;
          _iban_restricted_value: string;
          _currency?: string;
          _instructions?: string | null;
          _active_from?: string;
          _active_to?: string | null;
          _created_by?: string | null;
        };
        Returns: string;
      };
      admin_reconcile_payment: {
        Args: {
          _order_id: string;
          _submission_id: string;
          _decision: ReconciliationDecision;
          _bank_reference_normalized: string;
          _notes?: string | null;
          _reviewed_by?: string | null;
        };
        Returns: undefined;
      };
      review_payment_submission: {
        Args: { _order_id: string; _submission_id: string };
        Returns: undefined;
      };
      get_company_credit_ledger: {
        Args: { _company_id: string; _limit?: number; _offset?: number };
        Returns: {
          id: string;
          company_id: string;
          order_id: string | null;
          job_id: string | null;
          entry_type: CreditEntryType;
          quantity_delta: number;
          idempotency_key: string;
          actor_id: string;
          reason: string;
          created_at: string;
        }[];
      };
      adjust_credit_balance: {
        Args: {
          _company_id: string;
          _quantity_delta: number;
          _entry_type: CreditEntryType;
          _idempotency_key: string;
          _reason: string;
          _actor_id?: string | null;
        };
        Returns: undefined;
      };
      publish_outbox_event: {
        Args: { _event_type: string; _aggregate_id: string; _payload_minimal: Json };
        Returns: string;
      };
    };
    Enums: {
      account_type: AccountType;
      account_type_status: AccountTypeStatus;
      platform_role: PlatformRole;
      company_role: CompanyRole;
      company_verification_status: CompanyVerificationStatus;
      membership_status: MembershipStatus;
      company_profile_submission_status: CompanyProfileSubmissionStatus;
      order_status: OrderStatus;
      payment_submission_status: PaymentSubmissionStatus;
      reconciliation_decision: ReconciliationDecision;
      credit_entry_type: CreditEntryType;
    };
    CompositeTypes: Record<string, never>;
  };
};
