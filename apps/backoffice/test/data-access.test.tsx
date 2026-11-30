import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, vi } from "vitest";
import { DataAccessDownload } from "@/components/case/data-access-download";

const saved: string[] = [];
const createObjectURL = vi.fn(() => "blob:access");
const revokeObjectURL = vi.fn();
beforeEach(() => {
  saved.length = 0;
  createObjectURL.mockClear();
  revokeObjectURL.mockClear();
  // jsdom has neither: define them for the test, and remove them after it.
  Object.defineProperty(URL, "createObjectURL", { value: createObjectURL, configurable: true });
  Object.defineProperty(URL, "revokeObjectURL", { value: revokeObjectURL, configurable: true });
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    saved.push(this.download);
  });
});
afterEach(() => {
  Reflect.deleteProperty(URL, "createObjectURL");
  Reflect.deleteProperty(URL, "revokeObjectURL");
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("the data access file (CMP-004)", () => {
  it("fetches the applicant's file and saves it under the API's name", async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response('{"about":"x"}', {
          status: 200,
          headers: {
            "content-type": "application/json; charset=utf-8",
            "content-disposition": 'attachment; filename="data-access-APL-MARIA-2026-11-28.json"',
          },
        }),
    );
    vi.stubGlobal("fetch", fetchMock);
    render(<DataAccessDownload applicantId="APL-MARIA" />);
    expect(screen.getByText(/recorded in the audit log/)).toBeInTheDocument();
    expect(screen.getByText(/AML review records are left out on purpose/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Download data access file (JSON)" }));
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/compliance/applicants/APL-MARIA/data-access",
      expect.anything(),
    );
    expect(saved).toEqual(["data-access-APL-MARIA-2026-11-28.json"]);
    await vi.waitFor(() => expect(revokeObjectURL).toHaveBeenCalledWith("blob:access"));
  });

  it("a refused request says why, inline, and saves nothing", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              title: "Not found",
              status: 404,
              code: "NOT_FOUND",
              detail: "No such applicant, or it is not visible to your role.",
            }),
            { status: 404, headers: { "content-type": "application/problem+json" } },
          ),
      ),
    );
    render(<DataAccessDownload applicantId="APL-NOBODY" />);
    await userEvent.click(screen.getByRole("button", { name: "Download data access file (JSON)" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "The file was not downloaded. No such applicant, or it is not visible to your role.",
    );
    expect(saved).toEqual([]);
    expect(createObjectURL).not.toHaveBeenCalled();
  });
});
