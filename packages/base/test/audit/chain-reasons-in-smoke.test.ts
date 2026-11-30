import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { chainHash, checkLinks, GENESIS_HASH, type StoredLink } from "../../src/audit/audit-chain";

/**
 * The post-deploy smoke check prints a broken chain's reason only when it matches its allow-list
 * (`CHAIN_REASON` in scripts/deploy/smoke.mjs). Every reason this chain check can give, produced
 * by checkLinks itself over crafted entries, must pass that list: a reworded backend message, or
 * a typo in the list, fails here instead of turning a real reason into "reason withheld".
 */
const SMOKE = resolve(__dirname, "../../../../scripts/deploy/smoke.mjs");

function smokeAllowList(): RegExp {
  const text = readFileSync(SMOKE, "utf8");
  const literal = /const CHAIN_REASON =\s*\/(.+)\/;\n/.exec(text)?.[1];
  if (!literal) throw new Error("CHAIN_REASON not found in scripts/deploy/smoke.mjs");
  return new RegExp(literal);
}

const entry = (seq: number, prevHash: string): StoredLink => {
  const fields = {
    seq,
    occurredAt: "2026-11-29T00:00:00.000Z",
    actorId: "STF-X",
    actorName: "X",
    actorRole: "ADMIN",
    action: "TEST",
    caseId: null,
    caseReference: null,
    summary: "test",
    details: {},
  };
  return { ...fields, prevHash, hash: chainHash(prevHash, fields) };
};
const first = entry(1, GENESIS_HASH);

describe("the smoke check's chain-reason allow-list matches the backend's reasons (SM-2)", () => {
  it.each<[string, StoredLink[]]>([
    ["missing", [first, entry(3, first.hash)]],
    ["does not link", [first, entry(2, "f".repeat(64))]],
    ["changed", [first, { ...entry(2, first.hash), summary: "edited" }]],
  ])("the %s reason passes CHAIN_REASON exactly", (_kind, entries) => {
    const { problem, firstBrokenSeq } = checkLinks(entries, null);
    expect(firstBrokenSeq).toBe(2);
    expect(problem).toMatch(/^entry \d+ /);
    expect(smokeAllowList().test(problem as string)).toBe(true);
  });

  it("anything else does not pass it", () => {
    expect(smokeAllowList().test("Maria Santos edited entry 3")).toBe(false);
    expect(smokeAllowList().test("entry 3 was changed after it was written by Paolo")).toBe(false);
  });
});
