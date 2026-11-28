import type { CaseDetail, DisclosureStatementView } from "@loan/core";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, vi } from "vitest";
import { DisclosureStatementCard, instalmentWords } from "@/components/case/disclosure-statement";
import { SignDialog } from "@/components/case/sign-dialog";

afterEach(() => vi.unstubAllGlobals());

const BASIS =
  "The yearly rate that makes your monthly instalments repay the amount financed, worked out monthly and multiplied by 12.";

const statement = (patch: Partial<DisclosureStatementView> = {}): DisclosureStatementView => ({
  content: {
    caseReference: "APP-1001",
    borrowerName: "Maria Santos",
    product: "Personal loan",
    amountFinanced: "100000.00",
    financeCharge: "10500.00",
    totalPayable: "110500.00",
    monthlyRate: "0.0150",
    effectiveAnnualRate: "30.72",
    effectiveRateBasis: BASIS,
    instalments: 7,
    regularInstalment: "15785.71",
    finalInstalment: "15785.74",
    firstPayment:
      "The first instalment falls due one month after the loan is booked, then monthly on the same day.",
    schedule: "Core banking issues the dated repayment schedule when the loan is booked.",
    fees: "No fees are charged on this loan.",
    quoteMode: "SIMULATED",
  },
  hash: "a".repeat(64),
  acknowledged: null,
  ...patch,
});

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": status >= 400 ? "application/problem+json" : "application/json" },
  });

const detail = { id: "case-1", applicant: { fullName: "Maria Santos" } } as unknown as CaseDetail;

const dialogProps = {
  detail,
  busy: false,
  error: null,
  refusals: 0,
  onCancel: vi.fn(),
  onSubmit: vi.fn(),
  onAlreadySigned: vi.fn(),
};

describe("the disclosure statement (CMP-002)", () => {
  it("the card shows the cost, the rates with the effective rate's basis under it, the instalments in words, and no fees", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => json(statement())),
    );
    render(<DisclosureStatementCard caseId="case-1" version={1} />);
    const card = await screen.findByRole("region", { name: "Disclosure statement" });
    const rate = await within(card).findByText("30.72% a year");
    // The basis sits right under the effective rate.
    expect(rate.closest("dl")?.nextElementSibling).toHaveTextContent(BASIS);
    expect(card).toHaveTextContent("₱100,000.00");
    expect(card).toHaveTextContent("₱10,500.00");
    expect(card).toHaveTextContent("₱110,500.00");
    expect(card).toHaveTextContent("1.50%");
    expect(card).toHaveTextContent("6 monthly instalments of ₱15,785.71, then a final ₱15,785.74");
    expect(card).not.toHaveTextContent("legal review");
    expect(card).toHaveTextContent("No fees are charged on this loan.");
    expect(card).toHaveTextContent("dated repayment schedule when the loan is booked");
    expect(card).toHaveTextContent(/Simulated/);
    expect(card).toHaveTextContent(/Recording the e-signature also records/);
  });

  it("words equal instalments as one run", () => {
    const even = statement().content;
    expect(
      instalmentWords({
        ...even,
        instalments: 36,
        regularInstalment: "5000.00",
        finalInstalment: "5000.00",
      }),
    ).toBe("36 monthly instalments of ₱5,000.00");
  });

  it("a signed case's card says who recorded the acknowledgement and that it is the statement as shown", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        json(
          statement({ acknowledged: { byName: "Marco Bautista", at: "2026-11-02T06:00:00.000Z" } }),
        ),
      ),
    );
    render(<DisclosureStatementCard caseId="case-1" version={1} />);
    const card = await screen.findByRole("region", { name: "Disclosure statement" });
    expect(await within(card).findByText(/recorded by Marco Bautista/)).toHaveTextContent(
      /exactly as shown then/,
    );
  });

  it("signing waits for the acknowledgement, then sends it with the statement's hash", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => json(statement())),
    );
    const onSubmit = vi.fn();
    render(<SignDialog {...dialogProps} onSubmit={onSubmit} />);
    const dialog = await screen.findByRole("dialog");
    await within(dialog).findByText("30.72% a year");
    const confirm = within(dialog).getByRole("button", { name: "Record borrower e-signature" });
    expect(confirm).toBeDisabled();
    expect(dialog).toHaveTextContent(
      "Tick the acknowledgement once the borrower has read the statement.",
    );
    await userEvent.click(
      within(dialog).getByRole("checkbox", {
        name: "The borrower has read and acknowledged this disclosure statement.",
      }),
    );
    await userEvent.click(confirm);
    expect(onSubmit).toHaveBeenCalledWith({
      disclosureAcknowledged: true,
      disclosureHash: "a".repeat(64),
    });
  });

  it("after every refusal, even the same one twice, the statement is read again and the acknowledgement is cleared", async () => {
    const fetchMock = vi.fn(async () => json(statement()));
    vi.stubGlobal("fetch", fetchMock);
    const error = "The disclosure statement changed since it was shown.";
    const { rerender } = render(<SignDialog {...dialogProps} />);
    const dialog = await screen.findByRole("dialog");
    for (const refusals of [1, 2]) {
      const box = await within(dialog).findByRole("checkbox");
      await userEvent.click(box);
      expect(box).toBeChecked();
      rerender(<SignDialog {...dialogProps} error={error} refusals={refusals} />);
      await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1 + refusals));
      expect(within(dialog).getByRole("checkbox")).not.toBeChecked();
      expect(
        within(dialog).getByRole("button", { name: "Record borrower e-signature" }),
      ).toBeDisabled();
    }
  });

  it("when the statement read back is already acknowledged (a colleague signed first), it hands over with who signed", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(json(statement()))
      .mockResolvedValueOnce(
        json(statement({ acknowledged: { byName: "Ella Reyes", at: "2026-11-02T06:00:00.000Z" } })),
      );
    vi.stubGlobal("fetch", fetchMock);
    const onAlreadySigned = vi.fn();
    const { rerender } = render(<SignDialog {...dialogProps} onAlreadySigned={onAlreadySigned} />);
    await screen.findByRole("checkbox");
    rerender(
      <SignDialog
        {...dialogProps}
        error="This case is not in Offer."
        refusals={1}
        onAlreadySigned={onAlreadySigned}
      />,
    );
    await vi.waitFor(() => expect(onAlreadySigned).toHaveBeenCalledWith("Ella Reyes"));
  });

  it("when core banking cannot prepare the statement, the dialog says why and signing stays disabled", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        json(
          {
            title: "Provider unavailable",
            status: 503,
            code: "PROVIDER_UNAVAILABLE",
            detail:
              "Core banking could not prepare the disclosure statement. Try again shortly; the offer stays open.",
          },
          503,
        ),
      ),
    );
    render(<SignDialog {...dialogProps} />);
    const dialog = await screen.findByRole("dialog");
    expect(await within(dialog).findByText(/Core banking could not prepare/)).toBeInTheDocument();
    expect(within(dialog).queryByRole("checkbox")).toBeNull();
    expect(
      within(dialog).getByRole("button", { name: "Record borrower e-signature" }),
    ).toBeDisabled();
  });
});
