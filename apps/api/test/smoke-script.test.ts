import { type ChildProcess, spawn } from "node:child_process";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { resolve } from "node:path";

/**
 * SM-1..SM-3: scripts/deploy/smoke.mjs against a stand-in backoffice + API on localhost (no
 * database): what it checks, what it reports and its exit codes, that the default mode only
 * reads, that nothing it prints carries a cookie or the password, and the refusals that stop
 * it before any request.
 */
const SCRIPT = resolve(__dirname, "../../../scripts/deploy/smoke.mjs");
const COOKIE_MARK = "SMOKECOOKIEVALUE";

const ROLE: Record<string, string> = {
  paolo: "LOAN_OFFICER",
  joy: "LOAN_OFFICER",
  rina: "APPROVER",
  ben: "APPROVER",
  teo: "APPROVER",
  marco: "LOAN_OPERATIONS",
  ella: "LOAN_OPERATIONS_SUPERVISOR",
  lito: "LOAN_OPERATIONS_SUPERVISOR",
  diane: "COMPLIANCE",
  leo: "ADMIN",
  celia: "ADMIN",
};

/** The demo features' reads (smoke.mjs FEATURE_READS): path, and the account that reads it. */
const FEATURES: [string, string][] = [
  ["/features", "leo"],
  ["/reports/funnel", "rina"],
  ["/reports/decision-mix", "rina"],
  ["/reports/turnaround", "leo"],
  ["/reports/related-party", "diane"],
  ["/reports/segregation", "diane"],
  ["/sla/cases", "paolo"],
  ["/calendar", "leo"],
  ["/notifications", "paolo"],
  ["/intake/drafts", "paolo"],
  ["/models", "diane"],
  ["/automation", "leo"],
  ["/providers/usage", "leo"],
  ["/operations/exceptions", "ella"],
  ["/compliance/escalations", "diane"],
  ["/audit/events", "diane"],
];

interface Options {
  /** A feature read's answer other than 200: an HTTP status, or "off" (404 FEATURE_DISABLED). */
  features?: Record<string, number | "off">;
  refuse?: string[];
  modes?: Record<string, string>;
  ready?: number;
  decision?: string;
  /** Applicants that already have an open application (409 DUPLICATE_APPLICATION). */
  busy?: string[];
  /** GET /audit/verify: its status, and its body when 200. */
  audit?: { status: number; body?: Record<string, unknown> };
}
interface Fake {
  server: Server;
  url: string;
  hits: string[];
}

/** A stand-in for the backoffice (its sign-in page and /api proxy) and the API itself. */
async function fakeDeployment(o: Options = {}): Promise<Fake> {
  const hits: string[] = [];
  const server = createServer((req: IncomingMessage, res: ServerResponse) => {
    let body = "";
    req.on("data", (d) => {
      body += String(d);
    });
    req.on("end", () => {
      const path = (req.url ?? "").split("?")[0] ?? "";
      const route = `${req.method} ${path.replace(/^\/api(?=\/)/, "")}`;
      hits.push(route);
      const user = /session=SMOKECOOKIEVALUE-(\w+)/.exec(req.headers.cookie ?? "")?.[1];
      const json = (status: number, payload: unknown, headers: Record<string, string> = {}) => {
        res.writeHead(status, { "content-type": "application/json", ...headers });
        res.end(JSON.stringify(payload));
      };
      if (route === "GET /sign-in") {
        res.writeHead(200, { "content-type": "text/html" });
        res.end("<html>sign in</html>");
      } else if (route === "GET /health") json(200, { status: "ok" });
      else if (route === "GET /health/ready") {
        if ((o.ready ?? 200) === 200) json(200, { status: "ready" });
        else
          json(503, { code: "NOT_READY", detail: "Not ready: database migrations are pending." });
      } else if (route === "POST /auth/sign-in") {
        const { username } = JSON.parse(body) as { username: string };
        if (o.refuse?.includes(username)) json(401, { code: "UNAUTHENTICATED" });
        else
          json(
            200,
            { id: username },
            { "set-cookie": `session=${COOKIE_MARK}-${username}; HttpOnly` },
          );
      } else if (!user) json(401, { code: "UNAUTHENTICATED" });
      else if (route === "GET /auth/me") json(200, { id: user, role: ROLE[user] });
      else if (route === "GET /cases") json(200, { items: [] });
      else if (req.method === "GET" && FEATURES.some(([p]) => p === route.slice(4))) {
        const answer = o.features?.[route.slice(4)] ?? 200;
        if (answer === "off") json(404, { code: "FEATURE_DISABLED", detail: "Switched off." });
        // A failing read's body carries applicant data: the script must never print it.
        else if (answer !== 200)
          json(answer, { code: "INTERNAL_ERROR", detail: "relation loan_case: Maria Santos" });
        else json(200, { items: [{ applicant: "Maria Santos" }] });
      } else if (route === "GET /audit/verify") {
        const a = o.audit ?? { status: 200, body: { intact: true, checked: 42 } };
        json(a.status, a.body ?? { code: a.status === 403 ? "FORBIDDEN_ROLE" : "NOT_FOUND" });
      } else if (route === "GET /simulation/services") {
        const modes = { CREDIT_BUREAU: "OK", KYC_AML: "OK", CORE_BANKING: "OK", ...o.modes };
        json(
          200,
          Object.entries(modes).map(([service, mode]) => ({ service, mode })),
        );
      } else if (route === "POST /cases") {
        const { applicantId } = JSON.parse(body) as { applicantId: string };
        hits.push(`case for ${applicantId}`);
        if (o.busy?.includes(applicantId)) json(409, { code: "DUPLICATE_APPLICATION" });
        else json(201, { id: "case-1", reference: "APP-1099", status: o.decision ?? "OFFER" });
      } else if (route === "GET /cases/case-1/disclosure") json(200, { hash: "abc123" });
      else if (route === "POST /cases/case-1/sign") json(200, { status: "BOOKING" });
      else if (route === "POST /cases/case-1/booking") json(200, { status: "PENDING_CHECKER" });
      else if (route === "POST /cases/case-1/booking/approve") json(200, { status: "DISBURSED" });
      else json(404, { code: "NOT_FOUND" });
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const { port } = server.address() as AddressInfo;
  return { server, url: `http://127.0.0.1:${port}`, hits };
}

/** A local port nothing listens on (bound, then closed). */
async function closedPort(): Promise<string> {
  const s = createServer();
  await new Promise<void>((r) => s.listen(0, "127.0.0.1", r));
  const { port } = s.address() as AddressInfo;
  await new Promise((r) => s.close(r));
  return `http://127.0.0.1:${port}`;
}

/**
 * The three reasons the backend's chain check gives (packages/base/src/audit/audit-chain.ts).
 * packages/base/test/audit/chain-reasons-in-smoke.test.ts produces them with the backend's own
 * checkLinks and holds the script's allow-list to them; here they check the script prints each.
 */
const BACKEND_REASONS: [string, number, string][] = [
  ["missing", 2, "entry 2 is missing (found 3 next)"],
  ["does not link", 2, "entry 2 does not link to the entry before it"],
  ["changed", 2, "entry 2 was changed after it was written"],
];

const children = new Set<ChildProcess>();
function run(
  env: Record<string, string>,
  args: string[] = [],
): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((done) => {
    const child = spawn(process.execPath, [SCRIPT, ...args], {
      env: { PATH: process.env.PATH ?? "", ...env },
    });
    children.add(child);
    const timer = setTimeout(() => child.kill("SIGKILL"), 20_000);
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => {
      stdout += String(d);
    });
    child.stderr.on("data", (d) => {
      stderr += String(d);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      children.delete(child);
      done({ code, stdout, stderr });
    });
  });
}

let fake: Fake | undefined;
afterEach(async () => {
  for (const child of children) child.kill("SIGKILL");
  children.clear();
  if (fake) await new Promise((r) => fake?.server.close(r));
  fake = undefined;
});

const secretFree = (r: { stdout: string; stderr: string }) => {
  const all = r.stdout + r.stderr;
  expect(all).not.toContain(COOKIE_MARK);
  expect(all).not.toContain("session=");
  expect(all).not.toContain("Password123!");
};

describe("the smoke script passes a healthy deployment (SM-1)", () => {
  it("through the backoffice proxy: the sign-in page, every account and its read, the simulators; probes and journey skipped, nothing written", async () => {
    fake = await fakeDeployment();
    const r = await run({ SMOKE_URL: `${fake.url}/api` });
    expect(r.code).toBe(0);
    expect(r.stdout).toContain("✔ backoffice sign-in page answers");
    expect(r.stdout).toContain("· health probes: the backoffice proxy does not forward them");
    for (const [user, role] of Object.entries(ROLE)) {
      expect(r.stdout).toContain(`✔ ${user} (${role}) signs in and reads`);
    }
    expect(r.stdout).toContain("✔ all 3 simulated services are in OK mode");
    for (const [path, user] of FEATURES) {
      expect(r.stdout).toMatch(new RegExp(`^✔ [^:]+: ${path} answers \\(as ${user}\\)$`, "m"));
      expect(fake.hits).toContain(`GET ${path}`);
    }
    expect(r.stdout).toContain("✔ audit chain intact (42 entries checked)");
    expect(r.stdout).toContain("· journey: not run");
    expect(r.stdout).toContain("smoke: every check passed");
    // Default mode only reads, besides signing in; no report download (CSV) or data access file.
    expect(fake.hits.filter((h) => h.startsWith("POST") && h !== "POST /auth/sign-in")).toEqual([]);
    expect(fake.hits.filter((h) => h === "POST /auth/sign-in")).toHaveLength(11);
    expect(fake.hits.filter((h) => /\.csv$|data-access/.test(h))).toEqual([]);
    // A read's body (here: an applicant's name) is never printed.
    expect(r.stdout).not.toContain("Maria");
    secretFree(r);
  });

  it("a module switched off by its feature flag is reported, not failed", async () => {
    fake = await fakeDeployment({ features: { "/intake/drafts": "off" } });
    const r = await run({ SMOKE_URL: `${fake.url}/api` });
    expect(r.code).toBe(0);
    expect(r.stdout).toContain(
      "· email and file intake: /intake/drafts is switched off (feature flag)",
    );
    expect(r.stdout).toContain("smoke: every check passed");
    secretFree(r);
  });

  it("against the API itself it runs the health probes", async () => {
    fake = await fakeDeployment();
    const r = await run({ SMOKE_URL: fake.url });
    expect(r.code).toBe(0);
    expect(r.stdout).toContain("✔ /health is ok");
    expect(r.stdout).toContain("✔ /health/ready is ready");
    expect(r.stdout).toContain("· backoffice sign-in page: SMOKE_URL is the API itself");
  });

  it("with --journey it takes one application to DISBURSED, skipping a look-alike that already has one open", async () => {
    fake = await fakeDeployment({ busy: ["APL-HERNAN"] });
    const r = await run({ SMOKE_URL: `${fake.url}/api` }, ["--journey"]);
    expect(r.code).toBe(0);
    expect(r.stdout).toContain("✔ journey: APP-1099 was approved, booked and disbursed");
    expect(fake.hits.filter((h) => h.startsWith("case for "))).toEqual([
      "case for APL-HERNAN",
      "case for APL-TERESA",
    ]);
    expect(fake.hits).toEqual(
      expect.arrayContaining([
        "POST /cases",
        "GET /cases/case-1/disclosure",
        "POST /cases/case-1/sign",
        "POST /cases/case-1/booking",
        "POST /cases/case-1/booking/approve",
      ]),
    );
    secretFree(r);
  });

  it("the private-API check passes when the API's public URL does not answer", async () => {
    fake = await fakeDeployment();
    const r = await run({
      SMOKE_URL: `${fake.url}/api`,
      SMOKE_API_URL: await closedPort(),
      SMOKE_EXPECT_API_PRIVATE: "1",
      SMOKE_TIMEOUT_MS: "2000",
    });
    expect(r.code).toBe(0);
    expect(r.stdout).toContain("✔ the API's public URL does not answer (private, as expected)");
  });
});

describe("the smoke script fails a broken deployment with exit 1, saying what broke (SM-2)", () => {
  it("a refused sign-in, a simulator not in OK mode and a readiness 503 each fail, by name", async () => {
    fake = await fakeDeployment({
      refuse: ["ben"],
      modes: { CORE_BANKING: "OUTAGE" },
      ready: 503,
    });
    const r = await run({ SMOKE_URL: fake.url });
    expect(r.code).toBe(1);
    expect(r.stdout).toContain("✖ ben: sign-in failed (HTTP 401)");
    expect(r.stdout).toContain("✖ simulated services not in OK mode: CORE_BANKING OUTAGE");
    expect(r.stdout).toContain(
      "✖ /health/ready: HTTP 503 (Not ready: database migrations are pending.)",
    );
    expect(r.stdout).toContain("smoke: 3 check(s) failed");
    secretFree(r);
  });

  it("a demo feature whose read fails is named with its route and status only (exit 1), never its body", async () => {
    fake = await fakeDeployment({
      features: { "/reports/related-party": 500, "/models": 403 },
    });
    const r = await run({ SMOKE_URL: `${fake.url}/api` });
    expect(r.code).toBe(1);
    expect(r.stdout).toContain(
      "✖ related-party lending report: /reports/related-party HTTP 500 (as diane)",
    );
    expect(r.stdout).toContain("✖ model governance: /models HTTP 403 (as diane)");
    expect(r.stdout).toContain("smoke: 2 check(s) failed");
    expect(r.stdout).not.toMatch(/Maria|loan_case|INTERNAL_ERROR/);
    secretFree(r);
  });

  it("an account that cannot sign in fails the feature reads made as it, without sending them", async () => {
    fake = await fakeDeployment({ refuse: ["rina"] });
    const r = await run({ SMOKE_URL: `${fake.url}/api` });
    expect(r.code).toBe(1);
    expect(r.stdout).toContain(
      "✖ origination funnel report: cannot read /reports/funnel (rina did not sign in)",
    );
    expect(r.stdout).toContain(
      "✖ decision mix report: cannot read /reports/decision-mix (rina did not sign in)",
    );
    expect(fake.hits).not.toContain("GET /reports/funnel");
    secretFree(r);
  });

  it("a broken audit chain fails naming only the entry and the API's reason", async () => {
    fake = await fakeDeployment({
      audit: {
        status: 200,
        body: {
          intact: false,
          checked: 7,
          firstBrokenSeq: 8,
          problem: "entry 8 was changed after it was written",
          headHash: "deadbeef",
          actorName: "Paolo Tan",
        },
      },
    });
    const r = await run({ SMOKE_URL: `${fake.url}/api` });
    expect(r.code).toBe(1);
    expect(r.stdout).toContain(
      "✖ audit chain broken at entry 8: entry 8 was changed after it was written",
    );
    expect(r.stdout).not.toMatch(/Paolo|deadbeef/);
    secretFree(r);
  });

  it.each(BACKEND_REASONS)(
    "each reason the backend gives (%s) is printed as it is",
    async (_kind, seq, problem) => {
      fake = await fakeDeployment({
        audit: { status: 200, body: { intact: false, firstBrokenSeq: seq, problem } },
      });
      const r = await run({ SMOKE_URL: `${fake.url}/api` });
      expect(r.code).toBe(1);
      expect(r.stdout).toContain(`✖ audit chain broken at entry ${seq}: ${problem}`);
      secretFree(r);
    },
  );

  it("a reason outside the API's fixed vocabulary is withheld, never printed", async () => {
    fake = await fakeDeployment({
      audit: {
        status: 200,
        body: { intact: false, firstBrokenSeq: 3, problem: "Maria Santos edited entry 3" },
      },
    });
    const r = await run({ SMOKE_URL: `${fake.url}/api` });
    expect(r.code).toBe(1);
    expect(r.stdout).toContain("✖ audit chain broken at entry 3: reason withheld");
    expect(r.stdout).not.toContain("Maria");
    secretFree(r);
  });

  it.each([
    [
      403,
      "✖ audit chain: cannot verify it (HTTP 403: Compliance is not allowed to read /audit/verify)",
    ],
    [404, "✖ audit chain: cannot verify it (HTTP 404: the API has no /audit/verify)"],
  ])(
    "an audit verify answer of %i fails with a clear message, not a skip",
    async (status, line) => {
      fake = await fakeDeployment({ audit: { status } });
      const r = await run({ SMOKE_URL: `${fake.url}/api` });
      expect(r.code).toBe(1);
      expect(r.stdout).toContain(line);
      secretFree(r);
    },
  );

  // Fails if the boolean-intact guard goes: `{}` would then read as a broken chain at an
  // unknown entry, and a 500's problem body likewise, instead of saying the answer was wrong.
  it.each([
    [200, {}, "✖ audit chain: HTTP 200"],
    [500, { code: "INTERNAL_ERROR" }, "✖ audit chain: HTTP 500"],
  ])(
    "a malformed audit verify answer (HTTP %i) fails saying so, exit 1",
    async (status, body, line) => {
      fake = await fakeDeployment({ audit: { status, body } });
      const r = await run({ SMOKE_URL: `${fake.url}/api` });
      expect(r.code).toBe(1);
      expect(r.stdout).toContain(line);
      expect(r.stdout).not.toContain("audit chain broken");
      secretFree(r);
    },
  );

  it("a refused Diane sign-in fails the audit check too, saying why", async () => {
    fake = await fakeDeployment({ refuse: ["diane"] });
    const r = await run({ SMOKE_URL: `${fake.url}/api` });
    expect(r.code).toBe(1);
    expect(r.stdout).toContain("✖ diane: sign-in failed (HTTP 401)");
    expect(r.stdout).toContain("✖ audit chain: cannot verify it (diane did not sign in)");
    expect(fake.hits).not.toContain("GET /audit/verify");
    secretFree(r);
  });

  /**
   * Run against a stand-in that answers every request with a 302 whose Location is built by
   * `location` from the off-host target's URL (or no Location at all, for null). The target is a
   * second stand-in that must never receive a request.
   */
  async function redirectRun(location: (target: string) => string | null) {
    const target = await fakeDeployment();
    const redirector = createServer((req, res) => {
      req.resume();
      const to = location(target.url);
      res.writeHead(302, to === null ? {} : { location: to });
      res.end();
    });
    await new Promise<void>((r) => redirector.listen(0, "127.0.0.1", r));
    const { port } = redirector.address() as AddressInfo;
    try {
      const r = await run({ SMOKE_URL: `http://127.0.0.1:${port}/api` });
      return { r, targetHits: [...target.hits], targetHost: new URL(target.url).host, port };
    } finally {
      await new Promise((r) => redirector.close(r));
      await new Promise((r) => target.server.close(r));
    }
  }

  /** What every redirect case must hold: exit 1, target unhit, no token, nothing secret. */
  const redirectRefused = (out: Awaited<ReturnType<typeof redirectRun>>) => {
    expect(out.r.code).toBe(1);
    expect(out.targetHits).toEqual([]);
    expect(out.r.stdout + out.r.stderr).not.toMatch(/SMOKESECRETTOKEN|stolen|login\?/);
    secretFree(out.r);
  };

  it("a redirect is not followed: the check fails naming only the target's host, and the target receives no request", async () => {
    const out = await redirectRun((t) => `${t}/stolen?token=SMOKESECRETTOKEN`);
    redirectRefused(out);
    expect(out.r.stdout).toContain(
      `✖ paolo: sign-in failed (HTTP 302, a redirect to ${out.targetHost}, not followed)`,
    );
    expect(out.r.stdout).toContain(
      `✖ backoffice sign-in page: HTTP 302, a redirect to ${out.targetHost}`,
    );
  });

  it("a redirect with user info in its Location prints the host only", async () => {
    const out = await redirectRun((t) => `${t.replace("http://", "http://u:SMOKESECRETTOKEN@")}/x`);
    redirectRefused(out);
    expect(out.r.stdout).toContain(`a redirect to ${out.targetHost}, not followed`);
  });

  it("a relative Location names the deployment's own host, without its path or query", async () => {
    const out = await redirectRun(() => "/login?token=SMOKESECRETTOKEN");
    redirectRefused(out);
    expect(out.r.stdout).toContain(`a redirect to 127.0.0.1:${out.port}, not followed`);
  });

  it.each([
    ["no Location header", () => null],
    ["an empty Location", () => ""],
    ["an unparseable Location (http://)", () => "http://"],
  ])('%s prints "an unnamed location", never the request\'s own host', async (_label, location) => {
    const out = await redirectRun(location as (t: string) => string | null);
    redirectRefused(out);
    expect(out.r.stdout).toContain("a redirect to an unnamed location, not followed");
    expect(out.r.stdout).not.toContain(`a redirect to 127.0.0.1:${out.port}`);
  });

  it("--journey fails, naming them, when every journey applicant has an open application", async () => {
    fake = await fakeDeployment({
      busy: ["APL-HERNAN", "APL-TERESA", "APL-ANA", "APL-LIZA", "APL-GRACE", "APL-ROSA"],
    });
    const r = await run({ SMOKE_URL: `${fake.url}/api` }, ["--journey"]);
    expect(r.code).toBe(1);
    expect(r.stdout).toContain("✖ journey: every journey applicant (APL-HERNAN, APL-TERESA");
  });

  it("--journey fails when the decision does not auto-approve", async () => {
    fake = await fakeDeployment({ decision: "REVIEW" });
    const r = await run({ SMOKE_URL: `${fake.url}/api` }, ["--journey"]);
    expect(r.code).toBe(1);
    expect(r.stdout).toContain("✖ journey: the decision left the case in REVIEW, not OFFER");
    expect(fake.hits).not.toContain("POST /cases/case-1/sign");
  });

  it("the private-API check fails when the API's public URL answers", async () => {
    fake = await fakeDeployment();
    const r = await run({
      SMOKE_URL: `${fake.url}/api`,
      SMOKE_API_URL: fake.url,
      SMOKE_EXPECT_API_PRIVATE: "1",
    });
    expect(r.code).toBe(1);
    expect(r.stdout).toContain("✖ the API's public URL answers (HTTP 200)");
  });

  it("nothing listening at all: every check fails, exit 1, no crash", async () => {
    const r = await run({ SMOKE_URL: await closedPort(), SMOKE_TIMEOUT_MS: "2000" });
    expect(r.code).toBe(1);
    expect(r.stdout).toContain("✖ /health: no answer");
    expect(r.stdout).toContain("✖ paolo: sign-in failed (no answer");
  });
});

describe("the smoke script refuses before sending anything (SM-3)", () => {
  it.each([
    [{ SMOKE_URL: "https://lending.example.invalid/api" }, "SMOKE_CONFIRM=lending.example.invalid"],
    [
      {
        SMOKE_URL: "@fake/api",
        SMOKE_API_URL: "https://api.example.invalid",
        SMOKE_EXPECT_API_PRIVATE: "1",
      },
      "SMOKE_CONFIRM=api.example.invalid",
    ],
    [
      {
        SMOKE_URL: "https://lending.example.invalid/api",
        SMOKE_CONFIRM: "other.example.invalid",
      },
      "SMOKE_CONFIRM=lending.example.invalid",
    ],
    // "localhost" as the user name, and a domain that merely starts with "localhost".
    [
      { SMOKE_URL: "http://localhost@lending.example.invalid/api" },
      "SMOKE_CONFIRM=lending.example.invalid",
    ],
    [
      { SMOKE_URL: "http://localhost.lending.example.invalid/api" },
      "SMOKE_CONFIRM=localhost.lending.example.invalid",
    ],
    [{ SMOKE_URL: "ftp://127.0.0.1/api" }, "SMOKE_URL must be an http(s) URL"],
    // Pointed at the stand-in ("@fake"), so "nothing sent" is a real observation.
    [
      { SMOKE_URL: "@fake/api", SMOKE_TIMEOUT_MS: "500" },
      "SMOKE_TIMEOUT_MS must be a whole number from 1000 to 60000",
    ],
    [
      { SMOKE_URL: "@fake/api", SMOKE_EXPECT_API_PRIVATE: "1" },
      "SMOKE_EXPECT_API_PRIVATE=1 needs SMOKE_API_URL",
    ],
  ])("refuses %j with exit 2", async (env, message) => {
    fake = await fakeDeployment();
    const url = fake.url;
    const resolved = Object.fromEntries(
      Object.entries(env as Record<string, string>).map(([k, v]) => [k, v.replace("@fake", url)]),
    );
    const r = await run(resolved);
    expect(r.code).toBe(2);
    expect(r.stderr).toContain(message);
    expect(fake.hits).toEqual([]);
  });

  it("refuses an unknown argument", async () => {
    fake = await fakeDeployment();
    const r = await run({ SMOKE_URL: `${fake.url}/api` }, ["--jouney"]);
    expect(r.code).toBe(2);
    expect(r.stderr).toContain('unknown argument "--jouney"');
    expect(fake.hits).toEqual([]);
  });
});
