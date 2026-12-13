"use client";

import { useState } from "react";

export function TransferDateTimeField({ label }: { label: string }) {
  const [transferredAt, setTransferredAt] = useState("");

  return (
    <label className="form-field">
      <span>{label}</span>
      <input
        aria-label={label}
        onChange={(event) => {
          const value = event.currentTarget.value;
          if (!value) {
            setTransferredAt("");
            return;
          }
          const parsed = new Date(value);
          setTransferredAt(Number.isNaN(parsed.getTime()) ? "" : parsed.toISOString());
        }}
        required
        type="datetime-local"
      />
      <input name="transferredAt" type="hidden" value={transferredAt} />
    </label>
  );
}
