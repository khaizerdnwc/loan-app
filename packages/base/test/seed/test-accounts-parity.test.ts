import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { SEED_STAFF } from "../../src/seed/seed";

/**
 * The published test accounts (docs/TEST-ACCOUNTS.md) and the post-deploy smoke check's account
 * list (scripts/deploy/smoke.mjs) name exactly the seeded staff, with their names and roles. A
 * seed change that renames, adds or drops an account, or changes a role, fails here rather than
 * leaving reviewers with a wrong sign-in list or the smoke check failing in the field.
 */
const ROOT = resolve(__dirname, "../../../..");

/** The table's role words, as the seed's role codes (most specific first). */
const ROLE_WORDS: [string, string][] = [
  ["Loan operations supervisor", "LOAN_OPERATIONS_SUPERVISOR"],
  ["Loan operations", "LOAN_OPERATIONS"],
  ["Loan officer", "LOAN_OFFICER"],
  ["Approver", "APPROVER"],
  ["Compliance", "COMPLIANCE"],
  ["Admin", "ADMIN"],
];

function docAccounts(): { username: string; fullName: string; role: string }[] {
  const text = readFileSync(resolve(ROOT, "docs/TEST-ACCOUNTS.md"), "utf8");
  return text
    .split("\n")
    .filter((l) => /^\| `[a-z]+` \|/.test(l))
    .map((l) => {
      const [, username, fullName, roleText] = l.split("|").map((c) => c.trim());
      const role = ROLE_WORDS.find(([words]) => roleText?.startsWith(words))?.[1] ?? roleText;
      return {
        username: (username ?? "").replaceAll("`", ""),
        fullName: fullName ?? "",
        role: role ?? "",
      };
    });
}

function smokeAccounts(): { username: string; role: string }[] {
  const text = readFileSync(resolve(ROOT, "scripts/deploy/smoke.mjs"), "utf8");
  return [...text.matchAll(/\{ username: "([a-z]+)", role: "([A-Z_]+)"/g)].map((m) => ({
    username: m[1] as string,
    role: m[2] as string,
  }));
}

const seeded = SEED_STAFF.map((s) => ({
  username: s.username,
  fullName: s.fullName,
  role: s.role,
}));
const byName = <T extends { username: string }>(rows: T[]) =>
  [...rows].sort((a, b) => a.username.localeCompare(b.username));

describe("the published test accounts match the seed", () => {
  it("docs/TEST-ACCOUNTS.md lists every seeded staff account, with its name and role, and no other", () => {
    expect(byName(docAccounts())).toEqual(byName(seeded));
  });

  it("the smoke check signs in every seeded account under its seeded role, and no other", () => {
    expect(byName(smokeAccounts())).toEqual(
      byName(seeded.map(({ username, role }) => ({ username, role }))),
    );
  });
});
