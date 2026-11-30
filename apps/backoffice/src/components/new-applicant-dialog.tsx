"use client";

import {
  type ApplicantView,
  COUNTER_SCAN_SAMPLES,
  type CoreCustomerView,
  type CounterScanKind,
  type CounterScanView,
  type IncomeChoice,
  type NewApplicantRequest,
} from "@loan/core";
import {
  Button,
  Callout,
  ConfirmDialog,
  Field,
  FormGrid,
  FormStack,
  formatAmountsInText,
  formatPeso,
  Input,
  KeyValues,
  SegmentedFilter,
  Select,
  SimulatedLabel,
} from "@loan/ui";
import { useState } from "react";
import { ApiError, api, errorMessage, fieldErrorsOf } from "@/lib/api";
import { toDecimalString } from "@/lib/application-schema";

type Mode = "CORE" | "NEW";

interface Facts {
  fullName: string;
  birthDate: string;
  governmentIdLast4: string;
  employer: string;
  employmentMonths: string;
  monthlyIncome: string;
  monthlyObligations: string;
}

const EMPTY: Facts = {
  fullName: "",
  birthDate: "",
  governmentIdLast4: "",
  employer: "",
  employmentMonths: "",
  monthlyIncome: "",
  monthlyObligations: "",
};

/**
 * Capture a new applicant at the branch (PRD INT-005): an existing WhiteBank customer found in
 * simulated core banking by customer number (PRD INT-002), or a walk-in new to the bank typed
 * in by hand. Core being down never stops the second: the dialog says so and offers it.
 * For a core customer, identity, account and relationship come from core (the API takes them
 * from there); the officer confirms employment and what the applicant declares.
 */
export function NewApplicantDialog({
  onCancel,
  onCreated,
  onChooseExisting,
}: {
  onCancel: () => void;
  onCreated: (a: ApplicantView) => void;
  /** The customer is already on file as this applicant: choose them instead. */
  onChooseExisting: (applicantId: string, fullName: string) => void;
}) {
  const [mode, setMode] = useState<Mode>("CORE");
  const [cif, setCif] = useState("");
  const [customer, setCustomer] = useState<CoreCustomerView | null>(null);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [coreDown, setCoreDown] = useState(false);
  const [facts, setFacts] = useState<Facts>(EMPTY);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  // Counter scans (PRD F3): what OCR read from a scanned ID and payslip (simulated).
  const [idScan, setIdScan] = useState<CounterScanView | null>(null);
  const [payslipScan, setPayslipScan] = useState<CounterScanView | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);
  const [incomeChoice, setIncomeChoice] = useState<IncomeChoice | null>(null);
  // The employer typed before a payslip scan replaced it, restored when that scan goes.
  const [employerBeforeScan, setEmployerBeforeScan] = useState("");
  // The last payslip scanned read no income: not kept, only said.
  const [payslipNoIncome, setPayslipNoIncome] = useState(false);

  function clearPayslip() {
    if (payslipScan?.employer) setFacts((f) => ({ ...f, employer: employerBeforeScan }));
    setPayslipScan(null);
    setIncomeChoice(null);
  }

  const set = (k: keyof Facts) => (e: { target: { value: string } }) =>
    setFacts((f) => ({ ...f, [k]: e.target.value }));

  async function find() {
    setLookupError(null);
    setCustomer(null);
    setCoreDown(false);
    setError(null);
    if (!cif.trim()) {
      setLookupError("Enter the customer number, e.g. CIF-100245.");
      return;
    }
    setBusy(true);
    try {
      const found = await api<CoreCustomerView>(`/customers/${encodeURIComponent(cif.trim())}`);
      setCustomer(found);
      setFacts({
        ...EMPTY,
        employer: found.employer,
        employmentMonths: String(found.employmentMonths),
        monthlyIncome: found.monthlyIncome,
        monthlyObligations: found.monthlyObligations,
      });
    } catch (e) {
      setCoreDown(e instanceof ApiError && e.status === 503);
      setLookupError(
        e instanceof ApiError && e.status === 404
          ? "Core banking has no customer with this number. Check it, or capture a new customer."
          : errorMessage(e),
      );
    } finally {
      setBusy(false);
    }
  }

  // Add applicant is offered only when the API would accept it: by hand, or for a customer
  // found in core who is not on file yet (one already on file is chosen instead).
  const blocked =
    mode === "CORE" && !customer
      ? "Find the customer in core banking first, or capture a customer new to the bank."
      : mode === "CORE" && customer?.applicantId
        ? "This customer is already on file: choose them instead."
        : null;

  async function scan(kind: CounterScanKind, sampleScan: string) {
    setBusy(true);
    setScanError(null);
    try {
      const read = await api<CounterScanView>("/applicants/scans", {
        method: "POST",
        body: { kind, sampleScan },
      });
      if (kind === "GOVERNMENT_ID") {
        setIdScan(read);
        setFacts((f) => ({
          ...f,
          fullName: read.fullName ?? f.fullName,
          birthDate: read.birthDate ?? f.birthDate,
          governmentIdLast4: read.governmentIdLast4 ?? f.governmentIdLast4,
        }));
      } else if (!read.monthlyIncome) {
        // Nothing to verify the income with: the scan is not kept or sent.
        setPayslipNoIncome(true);
      } else {
        setPayslipNoIncome(false);
        setPayslipScan(read);
        setIncomeChoice(null);
        // The employer the verified income comes from: the server takes it from the payslip.
        setEmployerBeforeScan(facts.employer);
        setFacts((f) => ({ ...f, employer: read.employer ?? f.employer }));
      }
    } catch (e) {
      // OCR down or a scan refused: nothing was recorded, and typing by hand still works.
      setScanError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    if (blocked) return;
    setBusy(true);
    setError(null);
    setFieldErrors({});
    const body: NewApplicantRequest = {
      ...(mode === "CORE" && customer ? { customerNumber: customer.customerNumber } : {}),
      fullName: facts.fullName.trim(),
      birthDate: facts.birthDate,
      governmentIdLast4: facts.governmentIdLast4.trim(),
      employer: facts.employer.trim(),
      // Blank is not 0 months: leave it out, and the API asks for it.
      employmentMonths:
        facts.employmentMonths.trim() === ""
          ? undefined
          : Number.parseInt(facts.employmentMonths, 10),
      monthlyIncome: toDecimalString(facts.monthlyIncome),
      monthlyObligations: toDecimalString(facts.monthlyObligations || "0"),
      // Walk-ins only: the server takes identity and verified income from the scans.
      ...(mode === "NEW" && idScan ? { idScanId: idScan.id } : {}),
      ...(mode === "NEW" && payslipScan ? { payslipScanId: payslipScan.id } : {}),
      ...(mode === "NEW" && payslipScan && incomeChoice ? { incomeChoice } : {}),
    };
    try {
      onCreated(await api<ApplicantView>("/applicants", { method: "POST", body }));
    } catch (e) {
      setError(errorMessage(e));
      const fields = fieldErrorsOf(e);
      setFieldErrors(fields);
      // The API refused a scan: clear it, so the fields it filled unlock for typing.
      if (fields.idScanId) setIdScan(null);
      if (fields.payslipScanId) clearPayslip();
    } finally {
      setBusy(false);
    }
  }

  const err = (name: keyof Facts) => fieldErrors[name];

  return (
    <ConfirmDialog
      open
      title="New or walk-in customer"
      description="Find an existing WhiteBank customer in core banking to pre-fill their details, or capture a customer new to the bank by hand."
      confirmLabel="Add applicant"
      busy={busy}
      error={error}
      confirmDisabled={blocked}
      onConfirm={save}
      onCancel={onCancel}
    >
      <FormStack>
        <SegmentedFilter
          label="Customer"
          value={mode}
          onChange={(m) => {
            setMode(m);
            setError(null);
            setFieldErrors({});
          }}
          options={[
            { value: "CORE", label: "Existing customer" },
            { value: "NEW", label: "New to the bank" },
          ]}
        />

        {mode === "CORE" && (
          <>
            <div className="flex items-end gap-2">
              <div className="grow">
                <Field label="Customer number" error={lookupError ?? fieldErrors.customerNumber}>
                  <Input
                    value={cif}
                    autoComplete="off"
                    placeholder="CIF-100245"
                    onChange={(e) => setCif(e.target.value)}
                  />
                </Field>
              </div>
              <Button variant="secondary" onClick={find} disabled={busy}>
                Find in core
              </Button>
            </div>
            {coreDown && (
              <Callout tone="warn" lead="Core banking is not answering.">
                Nothing was looked up. You can still capture this customer by hand.{" "}
                <Button size="sm" variant="secondary" onClick={() => setMode("NEW")}>
                  Capture by hand
                </Button>
              </Callout>
            )}
            {customer && (
              <div data-testid="core-customer" className="flex flex-col gap-3">
                <p className="flex items-center gap-2 text-sm">
                  <strong className="text-ink-900">From core banking</strong>
                  <SimulatedLabel what="core customer file" />
                </p>
                <KeyValues
                  items={[
                    { label: "Name", value: customer.fullName },
                    { label: "Customer for", value: `${customer.relationshipMonths} months` },
                    { label: "Deposit account", value: customer.depositAccount, mono: true },
                    { label: "Salary credits", value: formatPeso(customer.monthlyIncome) },
                  ]}
                />
                {customer.applicantId ? (
                  <Callout tone="info" lead="Already on file.">
                    This customer is applicant{" "}
                    <span className="font-mono text-xs">{customer.applicantId}</span>.{" "}
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() =>
                        onChooseExisting(customer.applicantId as string, customer.fullName)
                      }
                    >
                      Choose them
                    </Button>
                  </Callout>
                ) : (
                  <EmploymentFields
                    facts={facts}
                    set={set}
                    err={err}
                    incomeLabel="Declared monthly income (pesos)"
                  />
                )}
              </div>
            )}
          </>
        )}

        {mode === "NEW" && (
          <>
            <ScanPanel
              busy={busy}
              idScan={idScan}
              payslipScan={payslipScan}
              payslipNoIncome={payslipNoIncome}
              error={scanError ?? fieldErrors.idScanId ?? fieldErrors.payslipScanId ?? null}
              onScan={scan}
              onClearId={() => setIdScan(null)}
              onClearPayslip={clearPayslip}
            />
            <Field
              label="Full name"
              error={err("fullName")}
              hint={scanHint(idScan, idScan?.fullName ?? null, "the name")}
            >
              <Input
                value={facts.fullName}
                readOnly={Boolean(idScan?.fullName)}
                onChange={set("fullName")}
              />
            </Field>
            <FormGrid>
              <Field
                label="Birth date"
                error={err("birthDate")}
                hint={scanHint(idScan, idScan?.birthDate ?? null, "the birth date")}
              >
                <Input
                  type="date"
                  value={facts.birthDate}
                  readOnly={Boolean(idScan?.birthDate)}
                  onChange={set("birthDate")}
                />
              </Field>
              <Field
                label="Government ID (last 4 digits)"
                error={err("governmentIdLast4")}
                hint={
                  scanHint(idScan, idScan?.governmentIdLast4 ?? null, "the ID number") ??
                  "Only the last 4 digits are stored."
                }
              >
                <Input
                  inputMode="numeric"
                  maxLength={4}
                  value={facts.governmentIdLast4}
                  readOnly={Boolean(idScan?.governmentIdLast4)}
                  onChange={set("governmentIdLast4")}
                />
              </Field>
            </FormGrid>
            <EmploymentFields
              facts={facts}
              set={set}
              err={err}
              incomeLabel={
                payslipScan ? "Declared monthly income (pesos)" : "Monthly income (pesos)"
              }
              employerFromScan={payslipScan?.employer ? payslipScan.reference : null}
            />
            {payslipScan && (fieldErrors.incomeChoice || incomeChoice) && (
              <Callout tone="warn" lead="OCR mismatch.">
                {formatAmountsInText(
                  fieldErrors.incomeChoice ??
                    "The declared income differs from the payslip by more than the tolerance.",
                )}
                <div className="mt-2">
                  <SegmentedFilter
                    label="Income to use"
                    value={incomeChoice ?? ("" as IncomeChoice)}
                    onChange={(c) => setIncomeChoice(c)}
                    options={[
                      {
                        value: "USE_VERIFIED" as const,
                        label: `Use the payslip figure (${formatPeso(payslipScan.monthlyIncome ?? "0.00")})`,
                      },
                      { value: "KEEP_DECLARED" as const, label: "Keep declared, flag for review" },
                    ]}
                  />
                </div>
              </Callout>
            )}
            <Callout tone="info" lead="Not bookable yet.">
              A customer new to the bank has no WhiteBank deposit account, so the loan cannot be
              booked until one is opened and they are captured again from core banking.
            </Callout>
          </>
        )}
      </FormStack>
    </ConfirmDialog>
  );
}

/** Where an identity field came from: the ID scan, or what OCR could not read on it. */
function scanHint(
  scan: CounterScanView | null,
  read: string | null,
  what: string,
): string | undefined {
  if (!scan) return undefined;
  return read
    ? `From the scanned ID (simulated, ${scan.reference}).`
    : `OCR could not read ${what} on the ID: type it.`;
}

/**
 * The prototype's "Documents" card for a walk-in (PRD F3): scan the government ID (it fills the
 * identity, which then comes from the scan) and the payslip (its income is the verified figure).
 * The scanner and OCR are simulated, over synthetic documents. A scan is optional: everything
 * can be typed by hand, and is when OCR is down.
 */
function ScanPanel({
  busy,
  idScan,
  payslipScan,
  payslipNoIncome,
  error,
  onScan,
  onClearId,
  onClearPayslip,
}: {
  busy: boolean;
  idScan: CounterScanView | null;
  payslipScan: CounterScanView | null;
  /** The last payslip scanned read no income (and was not kept). */
  payslipNoIncome: boolean;
  error: string | null;
  onScan: (kind: CounterScanKind, sampleScan: string) => void;
  onClearId: () => void;
  onClearPayslip: () => void;
}) {
  const samples = (kind: CounterScanKind) => COUNTER_SCAN_SAMPLES.filter((x) => x.kind === kind);
  const [idSample, setIdSample] = useState(samples("GOVERNMENT_ID")[0]?.key ?? "");
  const [payslipSample, setPayslipSample] = useState(samples("PAYSLIP")[0]?.key ?? "");
  return (
    <div className="flex flex-col gap-3 rounded-btn border border-line p-3">
      <p className="flex items-center gap-2 text-sm">
        <strong className="text-ink-900">Scan documents</strong>
        <SimulatedLabel what="scanner and OCR" />
      </p>
      {/* One row per document, stacked: side by side in the dialog the Select left too little
          room and crowded its button (R8a-fix2). Each row lets the Select shrink (min-w-0)
          and keeps its button whole (shrink-0). */}
      <FormStack>
        <div className="flex min-w-0 items-end gap-2" data-scan-row="">
          <div className="min-w-0 flex-1">
            <Field label="Government ID to scan">
              <Select value={idSample} onChange={(e) => setIdSample(e.target.value)}>
                {samples("GOVERNMENT_ID").map((x) => (
                  <option key={x.key} value={x.key}>
                    {x.label}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          {idScan ? (
            <Button variant="ghost" className="shrink-0" onClick={onClearId} disabled={busy}>
              Clear ID scan
            </Button>
          ) : (
            <Button
              variant="secondary"
              className="shrink-0"
              onClick={() => onScan("GOVERNMENT_ID", idSample)}
              disabled={busy}
            >
              Scan ID
            </Button>
          )}
        </div>
        <div className="flex min-w-0 items-end gap-2" data-scan-row="">
          <div className="min-w-0 flex-1">
            <Field label="Payslip to scan">
              <Select value={payslipSample} onChange={(e) => setPayslipSample(e.target.value)}>
                {samples("PAYSLIP").map((x) => (
                  <option key={x.key} value={x.key}>
                    {x.label}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          {payslipScan ? (
            <Button variant="ghost" className="shrink-0" onClick={onClearPayslip} disabled={busy}>
              Clear payslip scan
            </Button>
          ) : (
            <Button
              variant="secondary"
              className="shrink-0"
              onClick={() => onScan("PAYSLIP", payslipSample)}
              disabled={busy}
            >
              Scan payslip
            </Button>
          )}
        </div>
      </FormStack>
      {payslipScan?.monthlyIncome && (
        <KeyValues
          items={[
            { label: "Payslip income (OCR)", value: formatPeso(payslipScan.monthlyIncome) },
            { label: "Payslip reading", value: payslipScan.reference, mono: true },
          ]}
        />
      )}
      {payslipNoIncome && (
        <Callout tone="warn" lead="OCR found no income on the payslip.">
          The scan was not used: type the income by hand, or scan another payslip.
        </Callout>
      )}
      {error && (
        <Callout tone="warn" lead="Scan not used.">
          {error}
        </Callout>
      )}
    </div>
  );
}

function EmploymentFields({
  facts,
  set,
  err,
  incomeLabel,
  employerFromScan = null,
}: {
  facts: Facts;
  set: (k: keyof Facts) => (e: { target: { value: string } }) => void;
  err: (k: keyof Facts) => string | undefined;
  incomeLabel: string;
  /** The payslip reading the employer comes from (then it is read-only), if any. */
  employerFromScan?: string | null;
}) {
  return (
    <>
      <FormGrid>
        <Field
          label="Employer"
          error={err("employer")}
          hint={
            employerFromScan
              ? `From the scanned payslip (simulated, ${employerFromScan}).`
              : undefined
          }
        >
          <Input
            value={facts.employer}
            readOnly={employerFromScan !== null}
            onChange={set("employer")}
          />
        </Field>
        <Field label="Months with employer" error={err("employmentMonths")}>
          <Input
            inputMode="numeric"
            value={facts.employmentMonths}
            onChange={set("employmentMonths")}
          />
        </Field>
      </FormGrid>
      <FormGrid>
        <Field label={incomeLabel} error={err("monthlyIncome")}>
          <Input inputMode="decimal" value={facts.monthlyIncome} onChange={set("monthlyIncome")} />
        </Field>
        <Field label="Monthly obligations (pesos)" error={err("monthlyObligations")}>
          <Input
            inputMode="decimal"
            value={facts.monthlyObligations}
            onChange={set("monthlyObligations")}
          />
        </Field>
      </FormGrid>
    </>
  );
}
