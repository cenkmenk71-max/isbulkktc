import type { OutreachProspectView } from "./outreach-prospect-types";

type OutreachProspectTableProps = {
  available: boolean;
  prospects: OutreachProspectView[];
  page: number;
  hasNextPage: boolean;
  labels: {
    anonymous: string;
    companyContact: string;
    intermediaryContact: string;
    sourceContact: string;
    previousPage: string;
    nextPage: string;
    noContact: string;
    noNeeds: string;
    empty: string;
    unavailable: string;
    permissionStatus: {
      not_established: string;
      pending_confirmation: string;
      confirmed: string;
      withdrawn: string;
    };
    channels: { email: string; phone: string; sms: string };
    noPermissionChannel: string;
    needsStatus: {
      needs_verification: string;
      open_confirmed: string;
      closed: string;
      filled: string;
      unknown: string;
    };
    contactHeading: string;
    needHeading: string;
    sourceHeading: string;
    employerHeading: string;
    deadlineLabel: string;
  };
};

export function OutreachProspectTable({
  available,
  prospects,
  page,
  hasNextPage,
  labels,
}: OutreachProspectTableProps) {
  if (!available) {
    return <p role="status">{labels.unavailable}</p>;
  }
  if (prospects.length === 0) {
    return (
      <div>
        <p role="status">{labels.empty}</p>
        {page > 1 ? <a href={"?crmPage=" + (page - 1)}>{labels.previousPage}</a> : null}
      </div>
    );
  }

  return (
    <div className="admin-outreach-prospects-table-wrap" role="region" aria-label={labels.employerHeading} tabIndex={0}>
      <table className="results-table">
        <thead>
          <tr>
            <th scope="col">{labels.employerHeading}</th>
            <th scope="col">{labels.needHeading}</th>
            <th scope="col">{labels.contactHeading}</th>
            <th scope="col">{labels.sourceHeading}</th>
          </tr>
        </thead>
        <tbody>
          {prospects.map((prospect) => (
            <tr key={prospect.id}>
              <td>
                <strong>{prospect.displayName ?? labels.anonymous}</strong>
              </td>
              <td>
                {prospect.jobNeeds.length > 0 ? (
                  <ul>
                    {prospect.jobNeeds.map((need, index) => {
                      const statusKey = need.status as keyof typeof labels.needsStatus;
                      return (
                        <li key={need.positionTitle + "-" + index}>
                          <strong>{need.positionTitle}</strong>
                          {need.locationText ? <small>{need.locationText}</small> : null}
                          {need.deadlineLocalText ? (
                            <small>{labels.deadlineLabel}: {need.deadlineLocalText}</small>
                          ) : null}
                          <small>{labels.needsStatus[statusKey] ?? labels.needsStatus.unknown}</small>
                          <small>
                            {need.sourceUrl
                              ? <a href={need.sourceUrl} target="_blank" rel="noopener noreferrer">{need.sourceLabel}</a>
                              : need.sourceLabel}
                          </small>
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  labels.noNeeds
                )}
              </td>
              <td>
                {prospect.contacts.length > 0 ? (
                  <ul>
                    {prospect.contacts.map((contact) => {
                      return (
                        <li key={contact.id}>
                          <strong>{contact.value}</strong>
                          <small>
                            {contact.role === "employer"
                              ? labels.companyContact
                              : contact.role === "source"
                                ? labels.sourceContact
                                : labels.intermediaryContact + (contact.displayName ? " · " + contact.displayName : "")}
                          </small>
                          <small>
                            {contact.sourceUrl
                              ? <a href={contact.sourceUrl} target="_blank" rel="noopener noreferrer">{contact.sourceLabel}</a>
                              : contact.sourceLabel}
                          </small>
                          {contact.permissions.length > 0
                            ? contact.permissions.map((permission) => (
                                <small key={permission.channel}>
                                  {labels.channels[permission.channel]} · {labels.permissionStatus[permission.status]}
                                </small>
                              ))
                            : <small>{labels.noPermissionChannel}</small>}
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  labels.noContact
                )}
              </td>
              <td>
                <ul>
                  {prospect.sources.map((source, index) => (
                    <li key={(source.pageNumber ?? "unknown") + "-" + index}>
                      {source.sourceUrl
                        ? <a href={source.sourceUrl} target="_blank" rel="noopener noreferrer">{source.sourceLabel}</a>
                        : source.sourceLabel}
                      {source.pageNumber !== null ? <small>PDF · {source.pageNumber}</small> : null}
                      {source.publisherName ? <small>{source.publisherName}</small> : null}
                    </li>
                  ))}
                </ul>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <nav aria-label={labels.employerHeading + " pagination"} className="admin-outreach-prospects-pagination">
        {page > 1 ? <a href={"?crmPage=" + (page - 1)}>{labels.previousPage}</a> : <span aria-disabled="true">{labels.previousPage}</span>}
        <span aria-current="page">{page}</span>
        {hasNextPage ? <a href={"?crmPage=" + (page + 1)}>{labels.nextPage}</a> : <span aria-disabled="true">{labels.nextPage}</span>}
      </nav>
    </div>
  );
}
