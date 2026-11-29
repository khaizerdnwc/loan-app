"use client";

import {
  CREDIT_MEMO_SECTION_MAX,
  type CreditMemoSections,
  type CreditMemoVersionView,
  type CreditMemoView,
  ProblemCode,
  type Role,
} from "@loan/core";
import {
  Button,
  Callout,
  Card,
  EmptyState,
  Field,
  FormStack,
  formatDateTime,
  formatNumber,
  Textarea,
  useToast,
} from "@loan/ui";
import { useEffect, useId, useRef, useState } from "react";
import { LoadState } from "@/components/load-state";
import { ApiError, api, errorMessage, fieldErrorsOf } from "@/lib/api";
import { useApi } from "@/lib/use-api";

/** Who reads the memo (the API refuses everyone else): loan officers, approvers, Compliance. */
const READERS = new Set<Role>(["LOAN_OFFICER", "APPROVER", "COMPLIANCE"]);

export function canReadCreditMemo(role: Role | null | undefined): boolean {
  return role != null && READERS.has(role);
}

const SECTIONS: { key: keyof CreditMemoSections; label: string; hint?: string }[] = [
  {
    key: "summary",
    label: "Summary",
    hint: "Pre-filled from the case's records. Check it before you save.",
  },
  { key: "strengths", label: "Strengths" },
  { key: "risks", label: "Risks" },
  { key: "mitigants", label: "Mitigants" },
  { key: "recommendation", label: "Recommendation" },
];

const EMPTY: CreditMemoSections = {
  summary: "",
  strengths: "",
  risks: "",
  mitigants: "",
  recommendation: "",
};

/** One version's sections, read-only. */
function MemoSections({ sections }: { sections: CreditMemoSections }) {
  return (
    <dl className="flex flex-col gap-3">
      {SECTIONS.map((s) => (
        <div key={s.key}>
          <dt className="text-xs font-bold tracking-wide text-mist-500 uppercase">{s.label}</dt>
          <dd className="mt-1 whitespace-pre-line text-ink-800">
            {sections[s.key] || "Not written."}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** The officer's text from a save refused as stale, and the version it was based on. */
interface Carried {
  sections: CreditMemoSections;
  base: number;
}

const savedBy = (v: CreditMemoVersionView) =>
  `Version ${v.version}, saved by ${v.authorName} on ${formatDateTime(v.createdAt)}.`;

/**
 * The credit memo card (PRD WF-008): the loan officer's written assessment of a referred case.
 * Optional: recommending does not need it. Before the first save it offers a draft pre-filled
 * from the case; each save adds a version on top of the one opened. When someone else saved
 * first, the save is refused and the officer's unsaved text is carried into the reloaded memo,
 * with the newer version shown beside it to compare. Read-only for approvers and Compliance,
 * and for everyone once the case has left review. Reloads after any action on the case.
 *
 * A saved version is a case event (CREDIT_MEMO_SAVED in the history), so a save calls
 * `onChanged`: the page bumps its version, the history re-reads, and this card's own version
 * effect reloads the memo (once). A stale save wrote nothing, so it reloads only the memo.
 */
export function CreditMemoCard({
  caseId,
  version,
  onChanged,
}: {
  caseId: string;
  version: number;
  onChanged: () => void;
}) {
  const memo = useApi<CreditMemoView>(`/cases/${caseId}/credit-memo`);
  const { reload } = memo;
  const seen = useRef(version);
  // The officer's text from a save refused as stale, kept across the reload.
  const [carried, setCarried] = useState<Carried | null>(null);
  useEffect(() => {
    if (seen.current === version) return;
    seen.current = version;
    void reload();
  }, [version, reload]);
  const m = memo.data;
  const latest = m?.latest ?? null;
  return (
    <Card region title="Credit memo" aside={latest ? `Version ${latest.version}` : "Optional"}>
      <LoadState loading={memo.loading && !m} error={memo.error} onRetry={memo.reload} />
      {m?.editable && (
        <MemoForm
          key={latest?.version ?? 0}
          caseId={caseId}
          view={m}
          carried={carried}
          reloadFailed={memo.error !== null}
          onSaved={() => {
            setCarried(null);
            // The page's version bump reloads the memo through the effect above.
            onChanged();
          }}
          onStale={(sections, base) => {
            // Nothing was written, so the case and its history are unchanged: reload the memo only.
            // If that reload fails, the error shows above with Try again and the text stays kept.
            setCarried({ sections, base });
            void reload();
          }}
        />
      )}
      {m && !m.editable && latest && (
        <div className="flex flex-col gap-3 text-sm">
          <p className="text-mist-500">
            {savedBy(latest)} {m.readOnlyReason}
          </p>
          <MemoSections sections={latest.sections} />
        </div>
      )}
      {m && !m.editable && !latest && (
        <EmptyState
          title="No credit memo was saved for this case."
          hint={m.readOnlyReason ?? undefined}
        />
      )}
      {m && m.versions.length > 1 && (
        <div className="mt-4 border-t border-line pt-3">
          <h3 className="text-xs font-bold tracking-wide text-mist-500 uppercase">
            Saved versions
          </h3>
          <p className="mt-1 text-xs text-mist-500">
            Every saved version is kept as written, for audit.
          </p>
          <ul aria-label="Saved versions" className="mt-2 flex flex-col gap-1 text-sm">
            {m.versions.map((v) => (
              <li key={v.version}>
                Version {v.version} · {v.authorName} · {formatDateTime(v.createdAt)}
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
}

function MemoForm({
  caseId,
  view,
  carried,
  reloadFailed,
  onSaved,
  onStale,
}: {
  caseId: string;
  view: CreditMemoView;
  carried: Carried | null;
  /** The memo's last reload failed (its error and Try again show above the form). */
  reloadFailed: boolean;
  onSaved: () => void;
  onStale: (sections: CreditMemoSections, base: number) => void;
}) {
  const toast = useToast();
  const unchangedId = useId();
  const heldId = useId();
  const latest = view.latest;
  const base = latest?.version ?? 0;
  const [sections, setSections] = useState<CreditMemoSections>(
    carried?.sections ?? latest?.sections ?? view.draft ?? EMPTY,
  );
  // Refused as stale, and the newer version has not loaded yet (its reload is still running, or
  // it failed): keep the text, but hold editing and saving until it loads, so nothing typed now
  // is lost on remount.
  const behind = carried !== null && base <= carried.base;
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const unchanged =
    latest !== null && SECTIONS.every((s) => sections[s.key] === latest.sections[s.key]);
  const tooLong = SECTIONS.some((s) => sections[s.key].length > CREDIT_MEMO_SECTION_MAX);

  const save = async () => {
    setSaving(true);
    setError(null);
    setFieldErrors({});
    try {
      await api<CreditMemoView>(`/cases/${caseId}/credit-memo`, {
        method: "POST",
        body: { baseVersion: base, sections },
      });
      toast(`Credit memo version ${base + 1} saved.`);
      onSaved();
    } catch (e) {
      if (e instanceof ApiError && e.code === ProblemCode.Conflict) {
        // Someone saved first: reload the memo and keep this text in the new form.
        onStale(sections, base);
        return;
      }
      setError(errorMessage(e));
      setFieldErrors(fieldErrorsOf(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <FormStack>
      {behind ? (
        <Callout tone="warn" lead="Not saved yet.">
          {reloadFailed
            ? "Someone saved a newer version after you opened the memo, and it could not be loaded. Your text is kept below. Use Try again above to load the newer version; you can then compare and save."
            : "Someone saved a newer version after you opened the memo. Loading it… Your text is kept below; you can compare and save once it has loaded."}
        </Callout>
      ) : carried && latest ? (
        <Callout tone="warn" lead="Not saved yet.">
          {latest.authorName} saved version {latest.version} after you opened the memo. Your text is
          kept below; compare it with version {latest.version}, then save to add version {base + 1}.
          <details className="mt-2">
            <summary className="cursor-pointer font-semibold">
              Show version {latest.version} as saved
            </summary>
            <div className="mt-2">
              <MemoSections sections={latest.sections} />
            </div>
          </details>
        </Callout>
      ) : (
        <p className="text-sm text-mist-500">
          {latest
            ? `${savedBy(latest)} Saving adds version ${base + 1}; earlier versions are kept for audit.`
            : "Optional. The approver reads it with the case. It becomes read-only once you recommend."}
        </p>
      )}
      {SECTIONS.map((s) => {
        const length = sections[s.key].length;
        const count = `${formatNumber(length)} of ${formatNumber(CREDIT_MEMO_SECTION_MAX)} characters.`;
        const over = length > CREDIT_MEMO_SECTION_MAX;
        return (
          <Field
            key={s.key}
            label={s.label}
            hint={!latest && s.hint ? `${s.hint} ${count}` : count}
            error={
              over
                ? `Keep this to ${formatNumber(CREDIT_MEMO_SECTION_MAX)} characters (now ${formatNumber(length)}).`
                : fieldErrors[`sections.${s.key}`]
            }
          >
            <Textarea
              rows={s.key === "summary" ? 6 : 3}
              readOnly={behind}
              value={sections[s.key]}
              onChange={(e) => setSections((prev) => ({ ...prev, [s.key]: e.target.value }))}
            />
          </Field>
        );
      })}
      {error && (
        <Callout tone="bad" alert lead="Could not save.">
          {error}
        </Callout>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Button
          variant="primary"
          busy={saving}
          disabled={behind || unchanged || tooLong}
          aria-describedby={behind ? heldId : unchanged ? unchangedId : undefined}
          onClick={() => void save()}
        >
          Save version {base + 1}
        </Button>
        {behind && (
          <p id={heldId} className="text-sm text-mist-500">
            Load the newer version before saving.
          </p>
        )}
        {!behind && unchanged && (
          <p id={unchangedId} className="text-sm text-mist-500">
            No changes since version {base}.
          </p>
        )}
      </div>
    </FormStack>
  );
}
