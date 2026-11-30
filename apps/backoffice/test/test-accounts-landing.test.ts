import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Role } from "@loan/core";
import { landingFor, navFor } from "@/lib/navigation";

/**
 * docs/TEST-ACCOUNTS.md tells a demo presenter where each account lands after signing in. That
 * column is prose, so nothing else notices when a sidebar label or a landing route changes.
 * Each "Lands on" cell (before any parenthetical note) must be the sidebar label of the item
 * `landingFor(role)` opens.
 */
const DOC = join(__dirname, "..", "..", "..", "docs", "TEST-ACCOUNTS.md");

/** The doc's role text to the role, most specific first ("Loan operations supervisor" before "Loan operations"). */
const ROLE_WORDS: [string, Role][] = [
  ["Loan operations supervisor", "LOAN_OPERATIONS_SUPERVISOR"],
  ["Loan operations", "LOAN_OPERATIONS"],
  ["Loan officer", "LOAN_OFFICER"],
  ["Approver", "APPROVER"],
  ["Compliance", "COMPLIANCE"],
  ["Admin", "ADMIN"],
];

function rows(): { username: string; role: Role; landsOn: string }[] {
  return readFileSync(DOC, "utf8")
    .split("\n")
    .filter((line) => /^\| `[a-z]+` \|/.test(line))
    .map((line) => {
      const cells = line.split("|").map((c) => c.trim());
      const username = (cells[1] ?? "").replaceAll("`", "");
      const roleText = cells[3] ?? "";
      const role = ROLE_WORDS.find(([words]) => roleText.startsWith(words))?.[1];
      if (!role) throw new Error(`${username}: no role matches "${roleText}"`);
      // The last cell is empty (the row ends with "|"), so "Lands on" is the one before it.
      const landsOn = (cells.at(-2) ?? "").split(" (")[0] ?? "";
      return { username, role, landsOn };
    });
}

function landingLabel(role: Role): string | undefined {
  const href = landingFor(role);
  return navFor(role)
    .flatMap((g) => g.items)
    .find((i) => i.href === href)?.label;
}

describe("docs/TEST-ACCOUNTS.md says where each account lands", () => {
  const table = rows();

  // The account list itself is held to the seed by packages/base/test/seed/test-accounts-parity.test.ts.
  it("reads a row for every role", () => {
    expect(new Set(table.map((r) => r.role))).toEqual(new Set(ROLE_WORDS.map(([, role]) => role)));
  });

  it.each(table)("$username lands on the sidebar item its role opens", ({ role, landsOn }) => {
    expect(landingLabel(role)).toBeDefined();
    expect(landsOn).toBe(landingLabel(role));
  });
});
