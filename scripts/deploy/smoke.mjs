#!/usr/bin/env node
// Post-deploy smoke check (docs/DEPLOY.md "Checks after deploying"): one command that says
// whether a deployed environment works. Plain Node 22, no dependencies. Synthetic data only.
//
//   SMOKE_URL=https://<backoffice>/api SMOKE_CONFIRM=<backoffice host> node scripts/deploy/smoke.mjs
//   SMOKE_URL=http://localhost:3101 node scripts/deploy/smoke.mjs --journey
//
// Settings (environment):
//   SMOKE_URL         the API root, or the backoffice's /api proxy        (default http://localhost:3101)
//   SMOKE_API_URL     the API's own root, for the /health and /health/ready probes. Unset: the
//                     probes run against SMOKE_URL when it is the API itself (no /api suffix),
//                     and are skipped when it is the backoffice proxy (which does not forward them)
//   SMOKE_EXPECT_API_PRIVATE=1  SMOKE_API_URL is the API's public hostname and must NOT answer
//                     (DEPLOY step 4: a private API behind TRUST_PROXY_HOPS); the probes are skipped
//   SMOKE_PASSWORD    the test accounts' password (default: the published test password,
//                     docs/TEST-ACCOUNTS.md; synthetic data, not a secret)
//   SMOKE_TIMEOUT_MS  per request, 1000–60000                            (default 15000)
//   SMOKE_CONFIRM     required for any host other than localhost: every non-local host the
//                     run will contact, exactly, comma-separated
//
// Checks, one ✔ / ✖ / · line each:
//   - the backoffice's sign-in page answers (when SMOKE_URL is the backoffice proxy);
//   - /health is ok and /health/ready is ready (or the API is private, with SMOKE_EXPECT_API_PRIVATE);
//   - every test account signs in, /auth/me names its role, and its role's main read answers;
//   - every simulated service is in OK mode;
//   - one read per feature shown in the demo (FEATURE_READS below), as the role that uses it;
//     a module switched off by its feature flag is reported (·), not failed;
//   - the audit log's hash chain is intact (GET /audit/verify as Diane, Compliance: a read;
//     a broken chain prints only the first broken entry's number and the API's reason);
//   - with --journey only: one application end to end (for a seeded applicant with Maria's
//     auto-approve profile: submitted, auto-approved, signed with its disclosure statement,
//     booked by Marco, approved by Ella) reaches DISBURSED. It writes rows that cannot be
//     deleted, so it is opt-in. A new walk-in has no simulated bureau file and is referred,
//     so the journey uses the seeded look-alikes, skipping any that already has an open
//     application (one per applicant, INT-007); disbursing frees the applicant for next time.
//
// Default mode only reads, besides the sign-in audit entries the API records. Nothing printed
// carries a cookie, a token or the password. Redirects are never followed: a 3xx fails the check
// that got it, naming only the host it points to.
// Exit codes: 0 every check passed, 1 a check failed, 2 bad settings or an unconfirmed host
// (checked before any request is sent).

const settings = { ...process.env };
const args = process.argv.slice(2);

function refuse(message) {
  console.error(`smoke: ${message}`);
  process.exit(2);
}

for (const arg of args) {
  if (arg !== "--journey") refuse(`unknown argument "${arg}" (the only one is --journey)`);
}
const JOURNEY = args.includes("--journey");

function urlSetting(name, fallback) {
  const raw = settings[name] ?? fallback;
  if (raw === undefined || raw === "") return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error("protocol");
    return raw.replace(/\/$/, "");
  } catch {
    refuse(`${name} must be an http(s) URL (got "${raw}")`);
  }
}

const BASE = urlSetting("SMOKE_URL", "http://localhost:3101");
const API = urlSetting("SMOKE_API_URL", undefined);
const EXPECT_PRIVATE = settings.SMOKE_EXPECT_API_PRIVATE === "1";
if (EXPECT_PRIVATE && !API)
  refuse("SMOKE_EXPECT_API_PRIVATE=1 needs SMOKE_API_URL (the API's public hostname)");
const PASSWORD = settings.SMOKE_PASSWORD ?? "Password123!";
const TIMEOUT_RAW = settings.SMOKE_TIMEOUT_MS ?? "15000";
const TIMEOUT_MS = Number(TIMEOUT_RAW);
if (!Number.isInteger(TIMEOUT_MS) || TIMEOUT_MS < 1000 || TIMEOUT_MS > 60_000) {
  refuse(`SMOKE_TIMEOUT_MS must be a whole number from 1000 to 60000 (got "${TIMEOUT_RAW}")`);
}

/** The backoffice's own root when SMOKE_URL is its /api proxy, else null. */
const WEB = BASE.endsWith("/api") ? BASE.slice(0, -"/api".length) : null;

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);
const confirmed = new Set(
  (settings.SMOKE_CONFIRM ?? "")
    .split(",")
    .map((h) => h.trim())
    .filter(Boolean),
);
for (const raw of [BASE, API]) {
  if (!raw) continue;
  const { host, hostname } = new URL(raw);
  if (!LOCAL_HOSTS.has(hostname) && !confirmed.has(host)) {
    refuse(
      `${host} is not local. Name every host this run contacts: SMOKE_CONFIRM=${host}` +
        (JOURNEY ? " (--journey writes synthetic rows that cannot be deleted)" : ""),
    );
  }
}

/**
 * Seeded applicants with Maria's auto-approve profile (docs/ASSUMPTIONS.md, seed personas),
 * tried in order for --journey. Not Paz (booking refused) or Dario (screening hold).
 */
const JOURNEY_APPLICANTS = [
  "APL-HERNAN",
  "APL-TERESA",
  "APL-ANA",
  "APL-LIZA",
  "APL-GRACE",
  "APL-ROSA",
];

/**
 * The test accounts (docs/TEST-ACCOUNTS.md), their role, and one read the page their role
 * lands on sends (the Dashboard, for every role since the UI refresh: ADR 0024, UX-7).
 */
const ACCOUNTS = [
  { username: "paolo", role: "LOAN_OFFICER", read: "/cases?view=queue" },
  { username: "joy", role: "LOAN_OFFICER", read: "/cases?view=queue" },
  { username: "rina", role: "APPROVER", read: "/cases?view=queue" },
  { username: "ben", role: "APPROVER", read: "/cases?view=queue" },
  { username: "teo", role: "APPROVER", read: "/cases?view=queue" },
  { username: "marco", role: "LOAN_OPERATIONS", read: "/cases?view=queue" },
  { username: "ella", role: "LOAN_OPERATIONS_SUPERVISOR", read: "/cases?view=queue" },
  { username: "lito", role: "LOAN_OPERATIONS_SUPERVISOR", read: "/cases?view=queue" },
  { username: "diane", role: "COMPLIANCE", read: "/cases?view=all" },
  { username: "leo", role: "ADMIN", read: "/simulation/services" },
  { username: "celia", role: "ADMIN", read: "/simulation/services" },
];

/**
 * One read per feature shown in the demo, as the account that uses it on screen, so a missing
 * migration or a broken module fails here rather than mid-demo. Every handler below only reads,
 * checked down to its repository calls: none records an audit entry or changes a row (SM-4
 * fingerprints every table's content around a run). Left out because their handlers write:
 *   - the CSV downloads (/reports/*.csv): each records a REPORT_EXPORTED audit entry;
 *   - the data access file (/compliance/applicants/:id/data-access): records DATA_ACCESS_EXPORTED.
 * packages/base/test/seed/smoke-reads-parity.test.ts holds every path here to a GET handler that
 * the account's role may call.
 */
const FEATURE_READS = [
  { label: "feature flags", as: "leo", path: "/features" },
  { label: "origination funnel report", as: "rina", path: "/reports/funnel" },
  { label: "decision mix report", as: "rina", path: "/reports/decision-mix" },
  { label: "turnaround and SLA report", as: "leo", path: "/reports/turnaround" },
  { label: "related-party lending report", as: "diane", path: "/reports/related-party" },
  { label: "segregation of duties check", as: "diane", path: "/reports/segregation" },
  { label: "stage SLAs", as: "paolo", path: "/sla/cases" },
  { label: "business calendar", as: "leo", path: "/calendar" },
  { label: "staff notifications", as: "paolo", path: "/notifications" },
  { label: "email and file intake", as: "paolo", path: "/intake/drafts" },
  { label: "model governance", as: "diane", path: "/models" },
  { label: "automation controls", as: "leo", path: "/automation" },
  { label: "provider usage and cost", as: "leo", path: "/providers/usage" },
  { label: "booking exceptions", as: "ella", path: "/operations/exceptions" },
  { label: "AML escalations", as: "diane", path: "/compliance/escalations" },
  { label: "audit log search", as: "diane", path: "/audit/events" },
];

let failed = 0;
const line = (mark, text) => console.log(`${mark} ${text}`);
const pass = (text) => line("✔", text);
const fail = (text) => {
  failed++;
  line("✖", text);
};
const skip = (text) => line("·", text);

/**
 * One request, bounded; never throws. `body` is the parsed JSON, or null. Redirects are never
 * followed (`redirect: "manual"`): a 3xx would otherwise carry the request, and the session
 * cookie with it, to a host SMOKE_CONFIRM never named. A 3xx comes back with only the host it
 * points to (no path or query, which can carry tokens), and every check reports it as a failure.
 */
async function call(url, init = {}) {
  try {
    const res = await fetch(url, {
      ...init,
      redirect: "manual",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (res.status >= 300 && res.status < 400) {
      await res.body?.cancel();
      // Only the host, never the path, query or user info. A missing, empty or unreadable
      // Location is "an unnamed location" (resolving "" would name this request's own host).
      let redirect = "an unnamed location";
      const location = res.headers.get("location");
      if (location) {
        try {
          redirect = new URL(location, url).host || redirect;
        } catch {
          // unreadable: say so without echoing it
        }
      }
      return { status: res.status, body: null, headers: res.headers, redirect };
    }
    const text = await res.text();
    let body = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      body = null;
    }
    return { status: res.status, body, headers: res.headers };
  } catch (err) {
    return { status: 0, body: null, headers: null, error: err?.name ?? "error" };
  }
}

const statusText = (r) =>
  r.status === 0
    ? `no answer (${r.error})`
    : r.redirect
      ? `HTTP ${r.status}, a redirect to ${r.redirect}, not followed`
      : `HTTP ${r.status}`;

async function signIn(username) {
  const r = await call(`${BASE}/auth/sign-in`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ username, password: PASSWORD }),
  });
  if (r.status !== 200) return { error: statusText(r) };
  const cookie = r.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .find((c) => c.startsWith("session="));
  return cookie ? { cookie } : { error: "no session cookie in the answer" };
}

const get = (path, cookie) => call(`${BASE}${path}`, { headers: { cookie } });
const post = (path, cookie, body) =>
  call(`${BASE}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify(body ?? {}),
  });

async function checkWeb() {
  if (!WEB) return skip("backoffice sign-in page: SMOKE_URL is the API itself, nothing to check");
  const r = await call(`${WEB}/sign-in`);
  if (r.status === 200) pass("backoffice sign-in page answers");
  else fail(`backoffice sign-in page: ${statusText(r)}`);
}

async function checkProbes() {
  if (EXPECT_PRIVATE) {
    const r = await call(`${API}/health`);
    if (r.status === 0) pass("the API's public URL does not answer (private, as expected)");
    else
      fail(
        `the API's public URL answers (${statusText(r)}): it should be private; see docs/DEPLOY.md`,
      );
    return;
  }
  const root = API ?? (WEB ? null : BASE);
  if (!root) {
    return skip(
      "health probes: the backoffice proxy does not forward them; set SMOKE_API_URL to run them",
    );
  }
  const live = await call(`${root}/health`);
  if (live.status === 200 && live.body?.status === "ok") pass("/health is ok");
  else fail(`/health: ${statusText(live)}`);
  const ready = await call(`${root}/health/ready`);
  if (ready.status === 200 && ready.body?.status === "ready") pass("/health/ready is ready");
  else
    fail(
      `/health/ready: ${statusText(ready)}${ready.body?.detail ? ` (${ready.body.detail})` : ""}`,
    );
}

/** Sign every account in; returns the cookies by username (never printed). */
async function checkAccounts() {
  const cookies = new Map();
  for (const a of ACCOUNTS) {
    const s = await signIn(a.username);
    if (!s.cookie) {
      fail(`${a.username}: sign-in failed (${s.error})`);
      continue;
    }
    cookies.set(a.username, s.cookie);
    const me = await get("/auth/me", s.cookie);
    if (me.status !== 200 || me.body?.role !== a.role) {
      fail(
        `${a.username}: /auth/me ${me.status === 200 ? `names ${me.body?.role}, expected ${a.role}` : statusText(me)}`,
      );
      continue;
    }
    const read = await get(a.read, s.cookie);
    if (read.status === 200)
      pass(`${a.username} (${a.role}) signs in and reads ${a.read.split("?")[0]}`);
    else fail(`${a.username}: ${a.read.split("?")[0]} ${statusText(read)}`);
  }
  return cookies;
}

/** The API's chain reasons are a fixed vocabulary; anything else is withheld, never printed. */
const CHAIN_REASON =
  /^entry \d+ (is missing \(found \d+ next\)|does not link to the entry before it|was changed after it was written)$/;

async function checkAuditChain(cookies) {
  const cookie = cookies.get("diane");
  if (!cookie) return fail("audit chain: cannot verify it (diane did not sign in)");
  const r = await get("/audit/verify", cookie);
  if (r.status === 403) {
    return fail(
      "audit chain: cannot verify it (HTTP 403: Compliance is not allowed to read /audit/verify)",
    );
  }
  if (r.status === 404)
    return fail("audit chain: cannot verify it (HTTP 404: the API has no /audit/verify)");
  if (r.status !== 200 || typeof r.body?.intact !== "boolean") {
    return fail(`audit chain: ${statusText(r)}`);
  }
  if (r.body.intact) {
    return pass(`audit chain intact (${Number(r.body.checked) || 0} entries checked)`);
  }
  const seq = Number.isInteger(r.body.firstBrokenSeq) ? r.body.firstBrokenSeq : "unknown";
  const reason = CHAIN_REASON.test(String(r.body.problem ?? ""))
    ? r.body.problem
    : "reason withheld";
  fail(`audit chain broken at entry ${seq}: ${reason}`);
}

async function checkSimulators(cookies) {
  const cookie = cookies.get("leo");
  if (!cookie) return fail("simulated services: cannot read them (leo did not sign in)");
  const r = await get("/simulation/services", cookie);
  if (r.status !== 200 || !Array.isArray(r.body))
    return fail(`simulated services: ${statusText(r)}`);
  const off = r.body.filter((s) => s.mode !== "OK");
  if (off.length === 0) pass(`all ${r.body.length} simulated services are in OK mode`);
  else
    fail(
      `simulated services not in OK mode: ${off.map((s) => `${s.service} ${s.mode}`).join(", ")} ` +
        "(a non-OK mode resets itself after 15 minutes; or switch it back as leo)",
    );
}

/** Each demo feature answers its read: status and route only, never a body. */
async function checkFeatures(cookies) {
  for (const f of FEATURE_READS) {
    const cookie = cookies.get(f.as);
    if (!cookie) {
      fail(`${f.label}: cannot read ${f.path} (${f.as} did not sign in)`);
      continue;
    }
    const r = await get(f.path, cookie);
    if (r.status === 200) pass(`${f.label}: ${f.path} answers (as ${f.as})`);
    else if (r.status === 404 && r.body?.code === "FEATURE_DISABLED")
      skip(`${f.label}: ${f.path} is switched off (feature flag)`);
    else fail(`${f.label}: ${f.path} ${statusText(r)} (as ${f.as})`);
  }
}

/** One application end to end, as a new synthetic walk-in (opt-in: it writes rows). */
async function journey(cookies) {
  const paolo = cookies.get("paolo");
  const marco = cookies.get("marco");
  const ella = cookies.get("ella");
  if (!paolo || !marco || !ella) return fail("journey: paolo, marco and ella must sign in first");
  const step = (name, r, expected) => {
    if (r.status === expected) return true;
    fail(`journey: ${name} ${statusText(r)}${r.body?.detail ? ` (${r.body.detail})` : ""}`);
    return false;
  };
  let created = null;
  for (const applicantId of JOURNEY_APPLICANTS) {
    const r = await post("/cases", paolo, {
      applicantId,
      amount: "60000.00",
      tenorMonths: 12,
      purpose: "Home improvement",
      submit: true,
      consent: { creditBureauCheck: true, dataProcessing: true, termsVersion: "1.0" },
    });
    // That applicant already has an open application: try the next look-alike.
    if (r.status === 409 && r.body?.code === "DUPLICATE_APPLICATION") continue;
    created = r;
    break;
  }
  if (!created) {
    return fail(
      `journey: every journey applicant (${JOURNEY_APPLICANTS.join(", ")}) has an open application`,
    );
  }
  if (!step("submitting the application", created, 201)) return;
  const id = created.body.id;
  if (created.body.status !== "OFFER") {
    return fail(
      `journey: the decision left the case in ${created.body.status}, not OFFER (auto-approve)`,
    );
  }
  const shown = await get(`/cases/${id}/disclosure`, marco);
  if (!step("reading the disclosure statement", shown, 200)) return;
  const signed = await post(`/cases/${id}/sign`, marco, {
    disclosureAcknowledged: true,
    disclosureHash: shown.body.hash,
  });
  if (!step("signing", signed, 200)) return;
  if (!step("submitting the booking", await post(`/cases/${id}/booking`, marco), 200)) return;
  const booked = await post(`/cases/${id}/booking/approve`, ella);
  if (!step("approving the booking", booked, 200)) return;
  if (booked.body?.status === "DISBURSED")
    pass(`journey: ${created.body.reference} was approved, booked and disbursed`);
  else fail(`journey: the case ended in ${booked.body?.status}, not DISBURSED`);
}

async function main() {
  console.log(
    `smoke: ${BASE}${JOURNEY ? " (with --journey: writes one synthetic application)" : ""}`,
  );
  await checkWeb();
  await checkProbes();
  const cookies = await checkAccounts();
  await checkSimulators(cookies);
  await checkFeatures(cookies);
  await checkAuditChain(cookies);
  if (JOURNEY) await journey(cookies);
  else skip("journey: not run (add --journey to run one application end to end; it writes rows)");
  console.log(failed === 0 ? "smoke: every check passed" : `smoke: ${failed} check(s) failed`);
  process.exit(failed === 0 ? 0 : 1);
}

main().catch((err) => {
  // A bug in this script, not a failed check: its class only (never a payload).
  console.error(`smoke: unexpected ${err?.name ?? "error"}`);
  process.exit(1);
});
