import type { CaseDetail, CreditMemoView, DecisionRecordView } from "@loan/core";
import { ToastProvider } from "@loan/ui";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, vi } from "vitest";
import CasePage from "@/app/(staff)/cases/[id]/page";
import { CreditMemoCard, canReadCreditMemo } from "@/components/case/credit-memo";

vi.mock("next/navigation", () => ({
  useParams: () => ({ id: "case-1" }),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/cases/case-1",
}));
const me = vi.hoisted(() => ({ role: "LOAN_OFFICER" }));
vi.mock("@/lib/session", () => ({
  useSession: () => ({ id: "STF-X", fullName: "Staff X", role: me.role }),
}));

afterEach(() => vi.unstubAllGlobals());

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": status >= 400 ? "application/problem+json" : "application/json" },
  });

const SECTIONS = {
  summary: "APP-1002 · Personal loan: PHP 200000.00 over 36 months for Home renovation.",
  strengths: "",
  risks: "",
  mitigants: "",
  recommendation: "",
};
const draftView: CreditMemoView = {
  latest: null,
  versions: [],
  draft: SECTIONS,
  editable: true,
  readOnlyReason: null,
};
const saved = (version: number, patch: Partial<CreditMemoView> = {}): CreditMemoView => ({
  latest: {
    version,
    sections: { ...SECTIONS, strengths: "Long tenure at work." },
    authorName: "Paolo Tan",
    createdAt: "2026-11-28T02:00:00.000Z",
  },
  versions: Array.from({ length: version }, (_, i) => ({
    version: version - i,
    authorName: "Paolo Tan",
    createdAt: "2026-11-28T02:00:00.000Z",
  })),
  draft: null,
  editable: true,
  readOnlyReason: null,
  ...patch,
});

const onChanged = vi.fn();
const renderCard = () => {
  onChanged.mockClear();
  return render(
    <ToastProvider>
      <CreditMemoCard caseId="case-1" version={1} onChanged={onChanged} />
    </ToastProvider>,
  );
};

describe("the credit memo card (WF-008)", () => {
  it("CM-UI-1 offers the pre-filled draft and saves version 1 on base 0 with the officer's sections", async () => {
    const fetch = vi.fn(async (_url: string, init?: RequestInit) =>
      init?.method === "POST" ? json(saved(1)) : json(draftView),
    );
    vi.stubGlobal("fetch", fetch);
    renderCard();
    const card = await screen.findByRole("region", { name: "Credit memo" });
    expect(await within(card).findByLabelText("Summary")).toHaveValue(SECTIONS.summary);
    expect(card).toHaveTextContent("Pre-filled from the case's records");
    expect(card).toHaveTextContent(/Optional/);
    await userEvent.type(within(card).getByLabelText("Strengths"), "Long tenure at work.");
    await userEvent.click(within(card).getByRole("button", { name: "Save version 1" }));
    const post = fetch.mock.calls.find(([, init]) => init?.method === "POST");
    expect(post?.[0]).toBe("/api/cases/case-1/credit-memo");
    expect(JSON.parse(String(post?.[1]?.body))).toEqual({
      baseVersion: 0,
      sections: { ...SECTIONS, strengths: "Long tenure at work." },
    });
    expect(await screen.findByText("Credit memo version 1 saved.")).toBeInTheDocument();
    // A save is a case event: the page is told, so its history re-reads.
    expect(onChanged).toHaveBeenCalledTimes(1);
  });

  it("CM-UI-2 a stale save keeps the officer's text, reloads the newer version beside it, and saves on top of it", async () => {
    const joys: CreditMemoView = {
      ...saved(2),
      latest: {
        version: 2,
        sections: { ...SECTIONS, strengths: "Joy's strengths." },
        authorName: "Joy Dela Cruz",
        createdAt: "2026-11-28T03:00:00.000Z",
      },
    };
    let current = saved(1);
    const posts: unknown[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) => {
        if (init?.method !== "POST") return json(current);
        posts.push(JSON.parse(String(init.body)));
        if (posts.length === 1) {
          current = joys;
          return json(
            {
              title: "Conflict",
              status: 409,
              code: "CONFLICT",
              detail:
                "The credit memo was saved again since you opened it (now version 2). Reload it, then add your changes.",
            },
            409,
          );
        }
        return json(saved(3));
      }),
    );
    renderCard();
    const card = await screen.findByRole("region", { name: "Credit memo" });
    const risks = await within(card).findByLabelText("Risks");
    // Unchanged from version 1: nothing to save yet, and the card says why.
    const save2 = within(card).getByRole("button", { name: "Save version 2" });
    expect(save2).toBeDisabled();
    expect(save2).toHaveAccessibleDescription("No changes since version 1.");
    await userEvent.type(risks, "Thin file.");
    await userEvent.click(within(card).getByRole("button", { name: "Save version 2" }));
    // The memo reloads at version 2 with the officer's text still in the boxes.
    expect(await within(card).findByText(/Not saved yet\./)).toBeInTheDocument();
    expect(card).toHaveTextContent("Joy Dela Cruz saved version 2 after you opened the memo");
    // A refused save wrote nothing: only the memo reloads, the page is not told.
    expect(onChanged).not.toHaveBeenCalled();
    expect(within(card).getByLabelText("Risks")).toHaveValue("Thin file.");
    expect(within(card).getByLabelText("Strengths")).toHaveValue("Long tenure at work.");
    expect(within(card).getByText("Show version 2 as saved")).toBeInTheDocument();
    expect(card).toHaveTextContent("Joy's strengths.");
    await userEvent.click(within(card).getByRole("button", { name: "Save version 3" }));
    expect(posts[1]).toEqual({
      baseVersion: 2,
      sections: { ...SECTIONS, strengths: "Long tenure at work.", risks: "Thin file." },
    });
    expect(await screen.findByText("Credit memo version 3 saved.")).toBeInTheDocument();
    expect(onChanged).toHaveBeenCalledTimes(1);
  });

  it("CM-UI-8 when the reload after a stale save fails: the error with Try again, the text kept and held, then compare once it loads", async () => {
    const joys: CreditMemoView = {
      ...saved(2),
      latest: {
        version: 2,
        sections: { ...SECTIONS, strengths: "Joy's strengths." },
        authorName: "Joy Dela Cruz",
        createdAt: "2026-11-28T03:00:00.000Z",
      },
    };
    let phase: "first" | "down" | "up" = "first";
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) => {
        if (init?.method === "POST") {
          phase = "down";
          return json(
            {
              title: "Conflict",
              status: 409,
              code: "CONFLICT",
              detail: "The credit memo was saved again since you opened it (now version 2).",
            },
            409,
          );
        }
        if (phase === "down") {
          return json(
            {
              title: "Service unavailable",
              status: 503,
              code: "DATABASE_BUSY",
              detail: "The system is busy. Try again shortly.",
            },
            503,
          );
        }
        return json(phase === "first" ? saved(1) : joys);
      }),
    );
    renderCard();
    const card = await screen.findByRole("region", { name: "Credit memo" });
    await userEvent.type(await within(card).findByLabelText("Risks"), "Thin file.");
    await userEvent.click(within(card).getByRole("button", { name: "Save version 2" }));
    // The reload failed: its error shows with Try again, and the officer's text is kept.
    const alert = await within(card).findByRole("alert");
    expect(alert).toHaveTextContent("The system is busy. Try again shortly.");
    expect(card).toHaveTextContent("Someone saved a newer version after you opened the memo");
    const risks = within(card).getByLabelText("Risks");
    expect(risks).toHaveValue("Thin file.");
    expect(risks).toHaveAttribute("readonly");
    const held = within(card).getByRole("button", { name: "Save version 2" });
    expect(held).toBeDisabled();
    expect(held).toHaveAccessibleDescription("Load the newer version before saving.");
    expect(onChanged).not.toHaveBeenCalled();
    // Try again loads version 2: the text comes back editable, with version 2 to compare.
    phase = "up";
    await userEvent.click(within(alert).getByRole("button", { name: "Try again" }));
    expect(
      await within(card).findByText(/Joy Dela Cruz saved version 2 after you opened the memo/),
    ).toBeInTheDocument();
    const after = within(card).getByLabelText("Risks");
    expect(after).toHaveValue("Thin file.");
    expect(after).not.toHaveAttribute("readonly");
    expect(within(card).getByRole("button", { name: "Save version 3" })).toBeEnabled();
  });

  it("CM-UI-9 while the newer version is still loading after a stale save: says it is loading, claims no failure, and holds the text", async () => {
    let posted = false;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) => {
        if (init?.method === "POST") {
          posted = true;
          return json(
            {
              title: "Conflict",
              status: 409,
              code: "CONFLICT",
              detail: "The credit memo was saved again since you opened it (now version 2).",
            },
            409,
          );
        }
        // The reload after the refusal never answers during this test.
        return posted ? new Promise<Response>(() => {}) : json(saved(1));
      }),
    );
    renderCard();
    const card = await screen.findByRole("region", { name: "Credit memo" });
    await userEvent.type(await within(card).findByLabelText("Risks"), "Thin file.");
    await userEvent.click(within(card).getByRole("button", { name: "Save version 2" }));
    expect(await within(card).findByText(/Loading it…/)).toBeInTheDocument();
    expect(card).not.toHaveTextContent("could not be loaded");
    expect(within(card).queryByRole("alert")).toBeNull();
    expect(within(card).getByLabelText("Risks")).toHaveValue("Thin file.");
    expect(within(card).getByLabelText("Risks")).toHaveAttribute("readonly");
    expect(within(card).getByRole("button", { name: "Save version 2" })).toBeDisabled();
  });

  it("CM-UI-3 a section over the limit is flagged in words, with its count, and cannot be saved", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => json({ ...draftView, draft: { ...SECTIONS, risks: "r".repeat(4001) } })),
    );
    renderCard();
    const card = await screen.findByRole("region", { name: "Credit memo" });
    expect(
      await within(card).findByText("Keep this to 4,000 characters (now 4,001)."),
    ).toBeInTheDocument();
    expect(within(card).getByLabelText("Strengths")).toHaveAccessibleDescription(
      "0 of 4,000 characters.",
    );
    expect(within(card).getByRole("button", { name: "Save version 1" })).toBeDisabled();
  });

  it("CM-UI-7 a field error from the API shows under its section", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) =>
        init?.method === "POST"
          ? json(
              {
                title: "Validation failed",
                status: 400,
                code: "VALIDATION_FAILED",
                detail: "Check the highlighted fields.",
                errors: [
                  {
                    field: "sections.mitigants",
                    message: "sections.mitigants Write this section as text (it may be empty).",
                  },
                ],
              },
              400,
            )
          : json(draftView),
      ),
    );
    renderCard();
    const card = await screen.findByRole("region", { name: "Credit memo" });
    await within(card).findByLabelText("Summary");
    await userEvent.click(within(card).getByRole("button", { name: "Save version 1" }));
    expect(await within(card).findByRole("alert")).toHaveTextContent("Could not save.");
    expect(within(card).getByLabelText("Mitigants")).toHaveAccessibleDescription(
      "Write this section as text (it may be empty).",
    );
  });

  it("CM-UI-4 read-only: the latest version's sections, who saved it, why it is read-only, and the versions", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        json(
          saved(2, {
            editable: false,
            readOnlyReason: "Only a loan officer writes the credit memo.",
          }),
        ),
      ),
    );
    renderCard();
    const card = await screen.findByRole("region", { name: "Credit memo" });
    expect(await within(card).findByText("Long tenure at work.")).toBeInTheDocument();
    expect(card).toHaveTextContent("Version 2, saved by Paolo Tan");
    expect(card).toHaveTextContent("Only a loan officer writes the credit memo.");
    expect(within(card).queryByRole("textbox")).toBeNull();
    expect(within(card).queryByRole("button", { name: /Save/ })).toBeNull();
    expect(within(card).getAllByText("Not written.")).toHaveLength(3);
    const list = within(card).getByRole("list", { name: "Saved versions" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(2);
  });

  it("CM-UI-5 read-only with nothing saved says so (the draft is not shown as a memo)", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        json({
          ...draftView,
          draft: null,
          editable: false,
          readOnlyReason:
            "The credit memo is read-only once the case has left review (after the recommendation).",
        }),
      ),
    );
    renderCard();
    const card = await screen.findByRole("region", { name: "Credit memo" });
    expect(
      await within(card).findByText("No credit memo was saved for this case."),
    ).toBeInTheDocument();
    expect(card).not.toHaveTextContent("APP-1002");
  });

  it("CM-UI-6 readers are loan officers, approvers and Compliance", () => {
    expect(
      ["LOAN_OFFICER", "APPROVER", "COMPLIANCE"].every((r) => canReadCreditMemo(r as never)),
    ).toBe(true);
    for (const r of ["LOAN_OPERATIONS", "LOAN_OPERATIONS_SUPERVISOR", "ADMIN"]) {
      expect(canReadCreditMemo(r as never)).toBe(false);
    }
  });
});

const referredCase = {
  id: "case-1",
  reference: "APP-1002",
  productCode: "PL",
  requestedAmount: "200000.00",
  requestedTenorMonths: 36,
  status: "REVIEW",
  escalated: false,
  createdAt: "2026-11-28T01:00:00.000Z",
  updatedAt: "2026-11-28T01:00:00.000Z",
  channel: "BRANCH",
  applicant: {
    id: "APL-JOEL",
    fullName: "Joel Reyes",
    ageYears: 34,
    employer: "Synthetic Co.",
    employmentMonths: 30,
    relationshipMonths: 0,
    monthlyIncome: "60000.00",
    monthlyObligations: "12000.00",
    depositAccount: "WB-SAV-0002",
    governmentIdMasked: "••••-0002",
  },
  purpose: "Home renovation",
  decision: {
    id: "d1",
    caseId: "case-1",
    outcome: "REFER",
    score: 612,
    grade: "C",
    ruleSetVersion: "RS-PL-1",
    scorecardVersion: "SC-PL-1",
    ruleResults: [],
    scoreContributions: [],
    reasonCodes: [],
    referralTriggers: [],
    debtToIncome: "0.3500",
    monthlyRate: "0.0150",
    providerMode: "OK",
    inputs: {},
    inputsHash: "h",
    createdAt: "2026-11-28T01:00:00.000Z",
    automationMode: "LIVE",
    killSwitch: false,
    engineOutcome: "REFER",
  } as unknown as DecisionRecordView,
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

describe("the credit memo on the case page", () => {
  const renderPage = () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) =>
        url === "/api/cases/case-1"
          ? json(referredCase)
          : url === "/api/cases/case-1/credit-memo"
            ? json(draftView)
            : json([]),
      ),
    );
    render(
      <ToastProvider>
        <CasePage />
      </ToastProvider>,
    );
  };

  it.each(["LOAN_OFFICER", "APPROVER", "COMPLIANCE"])(
    "%s sees the card on a referred case",
    async (role) => {
      me.role = role;
      renderPage();
      expect(await screen.findByRole("region", { name: "Credit memo" })).toBeInTheDocument();
    },
  );

  it.each(["LOAN_OPERATIONS", "ADMIN"])("%s does not (the API refuses it too)", async (role) => {
    me.role = role;
    renderPage();
    await screen.findByRole("heading", { name: "Applicant" });
    await waitFor(() => expect(screen.queryByRole("region", { name: "Credit memo" })).toBeNull());
  });

  it("a saved version refreshes the activity history once, and the memo once", async () => {
    me.role = "LOAN_OFFICER";
    let memo = draftView;
    const fetch = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/cases/case-1") return json(referredCase);
      if (url === "/api/cases/case-1/credit-memo") {
        if (init?.method === "POST") {
          memo = saved(1);
          return json(memo);
        }
        return json(memo);
      }
      if (url === "/api/cases/case-1/activity") {
        return json(
          memo.latest
            ? [
                {
                  id: "e1",
                  action: "CREDIT_MEMO_SAVED",
                  summary: "Saved credit memo version 1.",
                  actorName: "Paolo Tan",
                  actorRole: "LOAN_OFFICER",
                  fromStatus: null,
                  toStatus: null,
                  createdAt: "2026-11-28T02:00:00.000Z",
                  details: { version: 1 },
                },
              ]
            : [],
        );
      }
      return json([]);
    });
    vi.stubGlobal("fetch", fetch);
    render(
      <ToastProvider>
        <CasePage />
      </ToastProvider>,
    );
    const card = await screen.findByRole("region", { name: "Credit memo" });
    await within(card).findByLabelText("Summary");
    const calls = (path: string) =>
      fetch.mock.calls.filter(([u, init]) => u === path && init?.method !== "POST").length;
    const activityBefore = calls("/api/cases/case-1/activity");
    const memoBefore = calls("/api/cases/case-1/credit-memo");
    await userEvent.click(within(card).getByRole("button", { name: "Save version 1" }));
    // The history shows the save without a page reload (the gate's e2e failure).
    expect(await screen.findByText("Saved credit memo version 1.")).toBeInTheDocument();
    expect(calls("/api/cases/case-1/activity")).toBe(activityBefore + 1);
    // One memo reload, not two (the card's version effect does it).
    await waitFor(() => expect(calls("/api/cases/case-1/credit-memo")).toBe(memoBefore + 1));
    expect(await within(card).findByText("Version 1")).toBeInTheDocument();
    // Let any late effect run, then check again: exactly one more of each, not two.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    expect(calls("/api/cases/case-1/activity")).toBe(activityBefore + 1);
    expect(calls("/api/cases/case-1/credit-memo")).toBe(memoBefore + 1);
  });
});
