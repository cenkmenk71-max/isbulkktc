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
  }>;
};

export type OutreachProspectsResult = {
  available: boolean;
  prospects: OutreachProspectView[];
  page: number;
  hasNextPage: boolean;
};
