export type OutreachProspectView = {
  id: string;
  identityKey: string;
  displayName: string | null;
  prospectType: "company" | "anonymous_employer";
  status: string;
  sources: Array<{
    id: string;
    pageNumber: number | null;
    sourceLabel: string;
    publisherName: string | null;
    sourceUrl: string | null;
  }>;
  contacts: Array<{
    id: string;
    kind: "phone" | "email" | "website";
    role: "employer" | "intermediary" | "source";
    displayName: string | null;
    value: string;
    sourceLabel: string;
    sourceUrl: string | null;
    permissions: Array<{
      channel: "email" | "phone" | "sms";
      status: "not_established" | "pending_confirmation" | "confirmed" | "withdrawn";
    }>;
  }>;
  jobNeeds: Array<{
    positionTitle: string;
    locationText: string | null;
    employmentType: string | null;
    deadlineLocalText: string | null;
    status: string;
    sourceLabel: string;
    sourceUrl: string | null;
  }>;
};

export type OutreachProspectsResult = {
  available: boolean;
  prospects: OutreachProspectView[];
  page: number;
  hasNextPage: boolean;
};
