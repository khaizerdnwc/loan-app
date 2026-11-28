"use client";

import { Button, Callout, Icon } from "@loan/ui";
import { useState } from "react";
import { apiFile, errorMessage } from "@/lib/api";
import { saveBlob } from "@/lib/download";

/**
 * Compliance's data access file for the case's applicant (PRD CMP-004): everything lending
 * holds on them, as a JSON file for a data subject's access request. The API records each one
 * in the audit log and leaves out anything about an AML review. A refusal says why, inline.
 */
export function DataAccessDownload({ applicantId }: { applicantId: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function download() {
    setBusy(true);
    setError(null);
    try {
      const { blob, fileName } = await apiFile(
        `/compliance/applicants/${encodeURIComponent(applicantId)}/data-access`,
        "data-access.json",
      );
      saveBlob(blob, fileName);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-4 border-t border-line-soft pt-4">
      <p className="mb-2 text-sm text-mist-500">
        For a data subject access request: everything lending holds on this applicant, as one JSON
        file. The download is recorded in the audit log. AML review records are left out on purpose:
        telling the applicant would be tipping-off.
      </p>
      <Button size="sm" variant="secondary" busy={busy} onClick={() => void download()}>
        <Icon name="download" className="size-4" />
        Download data access file (JSON)
      </Button>
      {error && (
        <Callout tone="bad" alert className="mt-3">
          The file was not downloaded. {error}
        </Callout>
      )}
    </div>
  );
}
