import { CasesRepository, createDataSource } from "@loan/base";
import { ProblemFilter, safeErrorMessage } from "../src/problem.filter";
import { type Harness, startHarness } from "./support/harness";

/**
 * A failed database write logs no applicant data (AGENTS.md §2.8; DL-1, DL-2): TypeORM's own
 * query logging is off (it printed `query failed: <SQL> -- PARAMETERS: [...]`), and the one line
 * the problem filter logs for an unexpected database error carries the class and SQLSTATE only.
 */
let h: Harness;
beforeAll(async () => {
  h = await startHarness();
});
afterAll(async () => {
  await h.close();
});

const asText = (a: unknown) =>
  typeof a === "string"
    ? a
    : a instanceof Uint8Array
      ? Buffer.from(a).toString("utf8")
      : JSON.stringify(a);

/** Everything written to stdout, stderr and the console while `fn` runs. */
async function captureOutput(fn: () => Promise<unknown>): Promise<string> {
  const chunks: string[] = [];
  const spies = [
    jest.spyOn(process.stdout, "write").mockImplementation((chunk: string | Uint8Array) => {
      chunks.push(asText(chunk));
      return true;
    }),
    jest.spyOn(process.stderr, "write").mockImplementation((chunk: string | Uint8Array) => {
      chunks.push(asText(chunk));
      return true;
    }),
    ...(["log", "info", "warn", "error", "debug"] as const).map((level) =>
      jest.spyOn(console, level).mockImplementation((...args: unknown[]) => {
        chunks.push(args.map(asText).join(" "));
      }),
    ),
  ];
  try {
    await fn();
    await new Promise((r) => setImmediate(r));
  } finally {
    for (const spy of spies) spy.mockRestore();
  }
  return chunks.join("\n");
}

describe("DL-1 a failing parameterised write logs neither the values nor the parameters", () => {
  it("a unique violation on an applicant write with a distinctive name leaves no trace of the name in the output", async () => {
    const NAME = "Zephyrine Quillfeather-Okonkwo";
    const repo = h.app.get(CasesRepository);
    const maria = await repo.findApplicant("APL-MARIA");
    const copy = { ...maria, fullName: NAME } as Parameters<CasesRepository["insertApplicant"]>[1];
    let failure: unknown;
    const output = await captureOutput(async () => {
      failure = await h.ds
        .transaction((m) => repo.insertApplicant(m, copy))
        .catch((e: unknown) => e);
      // As the API would: an unexpected error goes through the problem filter, which logs it.
      new ProblemFilter().toProblem(failure);
    });
    expect((failure as { driverError?: { code?: string } }).driverError?.code).toBe("23505");
    expect(output).not.toContain("Zephyrine");
    expect(output).not.toContain("Quillfeather");
    expect(output).not.toMatch(/PARAMETERS|query failed/);
    // Nor the key value of the row it collided with.
    expect(output).not.toContain("APL-MARIA");
    // The filter's own line is there, naming the class and SQLSTATE.
    expect(output).toContain("QueryFailedError (23505)");
  });
});

describe("DL-2 every DataSource the code opens has TypeORM's logging off", () => {
  it("the API's pool and a script's DataSource (migrate, seed) both say logging: false", async () => {
    expect(h.ds.options.logging).toBe(false);
    expect(createDataSource(process.env.DATABASE_URL as string).options.logging).toBe(false);
  });

  it("a migration-style failure names its table and constraint, never the row's values", async () => {
    // As a migration adding a constraint to a table holding a row that breaks it.
    const err = await h.ds
      .transaction(async (m) => {
        await m.query("CREATE TEMP TABLE dl_probe (holder text) ON COMMIT DROP");
        await m.query("INSERT INTO dl_probe (holder) VALUES ($1)", ["Zephyrine Quillfeather"]);
        await m.query(
          "ALTER TABLE dl_probe ADD CONSTRAINT dl_probe_holder_short CHECK (length(holder) < 5)",
        );
      })
      .catch((e: unknown) => e);
    const line = safeErrorMessage(err);
    expect(line).toMatch(/^QueryFailedError \(23514\): /);
    expect(line).toContain("table dl_probe");
    expect(line).toContain("constraint dl_probe_holder_short");
    expect(line).not.toMatch(/Zephyrine|Quillfeather|Failing row/);
  });

  it("the CLIs' error line drops quoted values from a database error", async () => {
    const err = await h.ds
      .query("SELECT $1::uuid", ["Zephyrine-not-a-uuid"])
      .catch((e: unknown) => e);
    const line = safeErrorMessage(err);
    expect(line).toMatch(/^QueryFailedError \(22P02\): /);
    expect(line).not.toContain("Zephyrine");
  });
});
