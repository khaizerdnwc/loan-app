import type { CaseDetail } from "@loan/core";
import { ToastProvider } from "@loan/ui";
import { render, screen, within } from "@testing-library/react";
import { afterEach, vi } from "vitest";
import CasePage from "@/app/(staff)/cases/[id]/page";

vi.mock("next/navigation", () => ({
  useParams: () => ({ id: "case-1" }),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/cases/case-1",
}));
const me = vi.hoisted(() => ({ role: "COMPLIANCE" }));
vi.mock("@/lib/session", () => ({
  useSession: () => ({ id: "STF-X", fullName: "Staff X", role: me.role }),
}));

afterEach(() => vi.unstubAllGlobals());

const detail = {
  id: "case-1",
  reference: "APP-1003",
  productCode: "PL",
  requestedAmount: "150000.00",
  requestedTenorMonths: 24,
  status: "REVIEW",
  outcome: null,
  grade: null,
  escalated: false,
  createdAt: "2026-11-28T01:00:00.000Z",
  updatedAt: "2026-11-28T01:00:00.000Z",
  applicant: {
    id: "APL-MARIA",
    fullName: "Maria Santos",
    ageYears: 31,
    employer: "Synthetic Co.",
    employmentMonths: 30,
    relationshipMonths: 18,
    monthlyIncome: "78000.00",
    monthlyObligations: "9000.00",
    depositAccount: "WB-SAV-0001",
    governmentIdMasked: "••••-0001",
  },
  purpose: "Tuition",
  decision: null,
  recommendation: null,
  approved: null,
  decline: null,
  withdrawal: null,
  closedFrom: null,
  expiresAt: null,
  consent: null,
  booking: null,
  loanAccountId: null,
  documents: [],
  infoRequest: null,
  allowedActions: [],
} as unknown as CaseDetail;

const applicantCard = async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) =>
      url === "/api/cases/case-1"
        ? new Response(JSON.stringify(detail), { status: 200 })
        : new Response("[]", { status: 200 }),
    ),
  );
  render(
    <ToastProvider>
      <CasePage />
    </ToastProvider>,
  );
  return (await screen.findByRole("heading", { name: "Applicant" })).closest(
    "section",
  ) as HTMLElement;
};

describe("the data access file on the case page (CMP-004)", () => {
  it("Compliance sees the download in the Applicant card", async () => {
    me.role = "COMPLIANCE";
    const card = await applicantCard();
    expect(
      within(card).getByRole("button", { name: "Download data access file (JSON)" }),
    ).toBeInTheDocument();
  });

  it.each(["LOAN_OFFICER", "APPROVER", "LOAN_OPERATIONS", "LOAN_OPERATIONS_SUPERVISOR", "ADMIN"])(
    "%s does not (the API refuses it too)",
    async (role) => {
      me.role = role;
      const card = await applicantCard();
      expect(within(card).queryByRole("button", { name: /data access file/ })).toBeNull();
    },
  );
});
