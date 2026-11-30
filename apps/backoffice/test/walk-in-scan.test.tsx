import type { ApplicantView, CounterScanView } from "@loan/core";
import { ToastProvider } from "@loan/ui";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, vi } from "vitest";
import NewApplicationPage from "@/app/(staff)/cases/new/page";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/cases/new",
}));
vi.mock("@/lib/session", () => ({
  useSession: () => ({ id: "STF-PAOLO", fullName: "Paolo Tan", role: "LOAN_OFFICER" }),
}));

afterEach(() => vi.unstubAllGlobals());

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

const ID_SCAN: CounterScanView = {
  id: "scan-id",
  reference: "OCR-S-11111111",
  kind: "GOVERNMENT_ID",
  fullName: "Liza Navarro",
  birthDate: "1992-04-30",
  governmentIdLast4: "3318",
  employer: null,
  monthlyIncome: null,
  providerMode: "SIMULATED",
};
const PAYSLIP_SCAN: CounterScanView = {
  id: "scan-payslip",
  reference: "OCR-S-22222222",
  kind: "PAYSLIP",
  fullName: "Liza Navarro",
  birthDate: null,
  governmentIdLast4: null,
  employer: "Meridian Logistics Inc.",
  monthlyIncome: "64000.00",
  providerMode: "SIMULATED",
};
const LIZA: ApplicantView = {
  id: "APL-W000000LIZA",
  fullName: "Liza Navarro",
  birthDate: "1992-04-30",
  ageYears: 34,
  employer: "Meridian Logistics Inc.",
  employmentMonths: 48,
  relationshipMonths: 0,
  monthlyIncome: "64000.00",
  monthlyObligations: "9000.00",
  depositAccount: "",
  governmentIdMasked: "•••• •••• 3318",
};

const renderPage = () =>
  render(
    <ToastProvider>
      <NewApplicationPage />
    </ToastProvider>,
  );

async function openNewToBank() {
  renderPage();
  await userEvent.click(await screen.findByRole("button", { name: "New or walk-in customer" }));
  const dialog = screen.getByRole("dialog");
  await userEvent.click(within(dialog).getByRole("button", { name: "New to the bank" }));
  return dialog;
}

describe("OCR at the counter in the walk-in dialog (WI-3, PRD F3)", () => {
  it("scans the ID (identity filled, read-only) and the payslip, shows the server's mismatch with the two choices, and sends the scans and the choice", async () => {
    const bodies: unknown[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: { method?: string; body?: string }) => {
        if (url === "/api/applicants/scans") {
          const b = JSON.parse(String(init?.body));
          return json(b.kind === "GOVERNMENT_ID" ? ID_SCAN : PAYSLIP_SCAN, 201);
        }
        if (url === "/api/applicants" && init?.method === "POST") {
          bodies.push(JSON.parse(String(init.body)));
          if (bodies.length === 1) {
            return json(
              {
                type: "about:blank",
                title: "Bad Request",
                status: 400,
                code: "VALIDATION_FAILED",
                detail: "The declared income differs from the payslip.",
                errors: [
                  {
                    field: "incomeChoice",
                    message:
                      "The declared ₱85000.00 differs from the payslip's ₱64000.00 (32.8% above), more than 15.0%: use the payslip figure, or keep the declared one and flag it for review.",
                  },
                ],
              },
              400,
            );
          }
          return json(LIZA, 201);
        }
        return json([]);
      }),
    );
    const dialog = await openNewToBank();
    expect(within(dialog).getByText(/Simulated/)).toBeVisible();
    await userEvent.click(within(dialog).getByRole("button", { name: "Scan ID" }));
    const name = within(dialog).getByLabelText("Full name");
    await vi.waitFor(() => expect(name).toHaveValue("Liza Navarro"));
    expect(name).toHaveAttribute("readonly");
    expect(name).toHaveAccessibleDescription(/From the scanned ID \(simulated, OCR-S-11111111\)/);
    await userEvent.click(within(dialog).getByRole("button", { name: "Scan payslip" }));
    expect(await within(dialog).findByText("₱64,000.00")).toBeVisible();
    // The employer the verified income comes from: from the payslip, read-only.
    expect(within(dialog).getByLabelText("Employer")).toHaveValue("Meridian Logistics Inc.");
    expect(within(dialog).getByLabelText("Employer")).toHaveAttribute("readonly");
    await userEvent.type(within(dialog).getByLabelText("Months with employer"), "48");
    await userEvent.type(within(dialog).getByLabelText("Declared monthly income (pesos)"), "85000");
    await userEvent.type(within(dialog).getByLabelText("Monthly obligations (pesos)"), "9000");
    await userEvent.click(within(dialog).getByRole("button", { name: "Add applicant" }));
    // The server decides: its sentence, with the amounts formatted, and the two choices.
    expect(await within(dialog).findByText(/OCR mismatch\./)).toBeVisible();
    expect(dialog).toHaveTextContent(
      "The declared ₱85,000.00 differs from the payslip's ₱64,000.00",
    );
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Use the payslip figure (₱64,000.00)" }),
    );
    await userEvent.click(within(dialog).getByRole("button", { name: "Add applicant" }));
    await vi.waitFor(() => expect(bodies).toHaveLength(2));
    expect(bodies[1]).toMatchObject({
      fullName: "Liza Navarro",
      idScanId: "scan-id",
      payslipScanId: "scan-payslip",
      incomeChoice: "USE_VERIFIED",
    });
  });

  it("with OCR down the scan says nothing was recorded, and the details stay typeable by hand", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) =>
        url === "/api/applicants/scans"
          ? json(
              {
                type: "about:blank",
                title: "Service Unavailable",
                status: 503,
                code: "PROVIDER_UNAVAILABLE",
                detail:
                  "OCR is not answering. Nothing was recorded: type the details by hand, or scan again.",
              },
              503,
            )
          : json([]),
      ),
    );
    const dialog = await openNewToBank();
    await userEvent.click(within(dialog).getByRole("button", { name: "Scan ID" }));
    expect(await within(dialog).findByText(/Scan not used\./)).toBeVisible();
    expect(dialog).toHaveTextContent("OCR is not answering. Nothing was recorded");
    const name = within(dialog).getByLabelText("Full name");
    expect(name).not.toHaveAttribute("readonly");
    await userEvent.type(name, "Liza Navarro");
    expect(name).toHaveValue("Liza Navarro");
  });

  it("an incomplete ID scan locks only what OCR read and says what it could not; a scan the API refuses is cleared, so its fields unlock", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: { method?: string; body?: string }) => {
        if (url === "/api/applicants/scans") {
          const b = JSON.parse(String(init?.body));
          return json(
            b.kind === "GOVERNMENT_ID" ? { ...ID_SCAN, birthDate: null } : PAYSLIP_SCAN,
            201,
          );
        }
        if (url === "/api/applicants" && init?.method === "POST") {
          return json(
            {
              type: "about:blank",
              title: "Bad Request",
              status: 400,
              code: "VALIDATION_FAILED",
              detail: "The payslip is not the applicant's.",
              errors: [
                {
                  field: "payslipScanId",
                  message:
                    "The payslip's employee name does not match the applicant's name: scan the applicant's own payslip, or type the income by hand.",
                },
              ],
            },
            400,
          );
        }
        return json([]);
      }),
    );
    const dialog = await openNewToBank();
    await userEvent.click(within(dialog).getByRole("button", { name: "Scan ID" }));
    await vi.waitFor(() =>
      expect(within(dialog).getByLabelText("Full name")).toHaveValue("Liza Navarro"),
    );
    expect(within(dialog).getByLabelText("Full name")).toHaveAttribute("readonly");
    const birth = within(dialog).getByLabelText("Birth date");
    expect(birth).not.toHaveAttribute("readonly");
    expect(
      within(dialog).getByText("OCR could not read the birth date on the ID: type it."),
    ).toBeVisible();
    await userEvent.type(within(dialog).getByLabelText("Employer"), "Typed Co.");
    await userEvent.click(within(dialog).getByRole("button", { name: "Scan payslip" }));
    expect(await within(dialog).findByText("₱64,000.00")).toBeVisible();
    expect(within(dialog).getByLabelText("Employer")).toHaveValue("Meridian Logistics Inc.");
    await userEvent.click(within(dialog).getByRole("button", { name: "Add applicant" }));
    // The refused payslip is cleared: its income gone, the employer typeable again and back to
    // what was typed before the scan (another person's employer does not stay in the form).
    expect(await within(dialog).findByText(/does not match the applicant's name/)).toBeVisible();
    expect(within(dialog).queryByText("Payslip income (OCR)")).toBeNull();
    expect(within(dialog).getByLabelText("Employer")).not.toHaveAttribute("readonly");
    expect(within(dialog).getByLabelText("Employer")).toHaveValue("Typed Co.");
    expect(within(dialog).getByRole("button", { name: "Scan payslip" })).toBeEnabled();
  });

  it("clearing a payslip scan restores the employer typed before it; a payslip that read no income is said, not kept, and not sent", async () => {
    const bodies: Record<string, unknown>[] = [];
    let payslips = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: { method?: string; body?: string }) => {
        if (url === "/api/applicants/scans") {
          payslips += 1;
          return json(
            payslips === 1
              ? PAYSLIP_SCAN
              : { ...PAYSLIP_SCAN, id: "scan-blank", monthlyIncome: null },
            201,
          );
        }
        if (url === "/api/applicants" && init?.method === "POST") {
          bodies.push(JSON.parse(String(init.body)));
          return json(LIZA, 201);
        }
        return json([]);
      }),
    );
    const dialog = await openNewToBank();
    await userEvent.type(within(dialog).getByLabelText("Employer"), "Typed Co.");
    await userEvent.click(within(dialog).getByRole("button", { name: "Scan payslip" }));
    expect(await within(dialog).findByText("₱64,000.00")).toBeVisible();
    expect(within(dialog).getByLabelText("Employer")).toHaveValue("Meridian Logistics Inc.");
    await userEvent.click(within(dialog).getByRole("button", { name: "Clear payslip scan" }));
    expect(within(dialog).getByLabelText("Employer")).toHaveValue("Typed Co.");
    expect(within(dialog).getByLabelText("Employer")).not.toHaveAttribute("readonly");

    // A payslip with no income: the scan result says so, and nothing about it is kept.
    await userEvent.click(within(dialog).getByRole("button", { name: "Scan payslip" }));
    expect(await within(dialog).findByText(/OCR found no income on the payslip\./)).toBeVisible();
    expect(within(dialog).queryByRole("button", { name: "Clear payslip scan" })).toBeNull();
    expect(within(dialog).getByLabelText("Monthly income (pesos)")).toBeVisible();
    expect(within(dialog).queryByLabelText("Declared monthly income (pesos)")).toBeNull();
    expect(within(dialog).getByLabelText("Employer")).toHaveValue("Typed Co.");

    await userEvent.type(within(dialog).getByLabelText("Full name"), "Liza Navarro");
    await userEvent.type(within(dialog).getByLabelText("Birth date"), "1992-04-30");
    await userEvent.type(within(dialog).getByLabelText("Government ID (last 4 digits)"), "3318");
    await userEvent.type(within(dialog).getByLabelText("Months with employer"), "48");
    await userEvent.type(within(dialog).getByLabelText("Monthly income (pesos)"), "64000");
    await userEvent.type(within(dialog).getByLabelText("Monthly obligations (pesos)"), "9000");
    await userEvent.click(within(dialog).getByRole("button", { name: "Add applicant" }));
    await vi.waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).not.toHaveProperty("payslipScanId");
    expect(bodies[0]).toMatchObject({ employer: "Typed Co.", monthlyIncome: "64000.00" });
  });
});

describe("the Scan documents rows never overlap (R8a-fix2)", () => {
  it("stacks the two rows; each lets its Select shrink and keeps its button whole", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => json([])),
    );
    const dialog = await openNewToBank();
    const rows = Array.from(dialog.querySelectorAll<HTMLElement>("[data-scan-row]"));
    expect(rows).toHaveLength(2);
    // One column (FormStack), never two side by side in the dialog.
    const parent = rows[0]?.parentElement;
    expect(parent).toBe(rows[1]?.parentElement);
    expect(parent?.className).toContain("flex-col");
    expect(parent?.className).not.toMatch(/grid-cols/);
    for (const [row, label, button] of [
      [rows[0], "Government ID to scan", "Scan ID"],
      [rows[1], "Payslip to scan", "Scan payslip"],
    ] as const) {
      if (!row) throw new Error("missing row");
      expect(row.className.split(/\s+/)).toContain("min-w-0");
      const select = within(row).getByRole("combobox", { name: label });
      const cell = row.firstElementChild as HTMLElement;
      expect(cell.contains(select)).toBe(true);
      expect(cell.className.split(/\s+/)).toEqual(expect.arrayContaining(["min-w-0", "flex-1"]));
      expect(within(row).getByRole("button", { name: button }).className.split(/\s+/)).toContain(
        "shrink-0",
      );
    }
  });
});
