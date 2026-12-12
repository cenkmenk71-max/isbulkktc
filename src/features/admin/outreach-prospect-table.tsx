import type { OutreachProspectView } from "./outreach-prospect-actions";

type OutreachProspectTableProps = {
  prospects: OutreachProspectView[];
  labels: {
    anonymous: string;
    companyContact: string;
    intermediaryContact: string;
    noContact: string;
    noNeeds: string;
    permissionNotEstablished: string;
    needsVerification: string;
    contactHeading: string;
    needHeading: string;
    sourceHeading: string;
    employerHeading: string;
    deadlineLabel: string;
  };
};

export function OutreachProspectTable({
  prospects,
  labels,
}: OutreachProspectTableProps) {
  if (prospects.length === 0) {
    return <p role="status">{labels.noNeeds}</p>;
  }

  return (
    <div className="admin-outreach-prospects-table-wrap">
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
                <small className="outreach-prospect-status">
                  {labels.needsVerification}
                </small>
              </td>
              <td>
                {prospect.jobNeeds.length > 0 ? (
                  <ul>
                    {prospect.jobNeeds.map((need, index) => (
                      <li key={need.positionTitle + "-" + index}>
                        <strong>{need.positionTitle}</strong>
                        {need.locationText ? <small>{need.locationText}</small> : null}
                        {need.deadlineLocalText ? (
                          <small>{labels.deadlineLabel}: {need.deadlineLocalText}</small>
                        ) : null}
                        <small>{labels.needsVerification}</small>
                      </li>
                    ))}
                  </ul>
                ) : (
                  labels.noNeeds
                )}
              </td>
              <td>
                {prospect.contacts.length > 0 ? (
                  <ul>
                    {prospect.contacts.map((contact) => (
                      <li key={contact.id}>
                        <strong>{contact.value}</strong>
                        <small>
                          {contact.role === "intermediary"
                            ? labels.intermediaryContact + (contact.displayName ? " · " + contact.displayName : "")
                            : labels.companyContact}
                        </small>
                        <small>{labels.permissionNotEstablished}</small>
                      </li>
                    ))}
                  </ul>
                ) : (
                  labels.noContact
                )}
              </td>
              <td>
                <ul>
                  {prospect.sources.map((source, index) => (
                    <li key={(source.pageNumber ?? "unknown") + "-" + index}>
                      {source.pageNumber === null
                        ? source.sourceLabel
                        : "PDF · s. " + source.pageNumber}
                      {source.publisherName ? <small>{source.publisherName}</small> : null}
                    </li>
                  ))}
                </ul>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
