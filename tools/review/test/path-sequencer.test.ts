import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

/** The integration suite's file order (tools/jest/path-sequencer.cjs): the same on every machine. */
const root = resolve(__dirname, "..", "..", "..");
const load = createRequire(__filename);
const SEQUENCER = join(root, "tools/jest/path-sequencer.cjs");
const PathSequencer = load(SEQUENCER) as new () => {
  sort(tests: { path: string }[]): { path: string }[];
  shard(
    tests: { path: string }[],
    opts: { shardIndex: number; shardCount: number },
  ): { path: string }[];
  allFailedTests(tests: { path: string }[]): { path: string }[];
};

const file = (name: string) => ({ path: join(root, "apps/api/test", name) });
const names = (tests: { path: string }[]) => tests.map((t) => t.path.split("/").pop());
// Given out of order, with an upper-case name: code-unit order puts it first, where a
// locale-aware sort (localeCompare) would put it last.
const tests = [
  "walk-in.e2e-spec.ts",
  "b.e2e-spec.ts",
  "Z.e2e-spec.ts",
  "a.e2e-spec.ts",
  "c.e2e-spec.ts",
].map(file);

describe("path-sequencer", () => {
  it("is the integration config's sequencer, so CI and local run the same order", () => {
    const config = load(join(root, "apps/api/jest.integration.config.js")) as {
      testSequencer?: string;
    };
    expect(config.testSequencer).toBe(SEQUENCER);
  });

  it("sorts by path in code-unit order, whatever order the files come in", () => {
    expect(names(new PathSequencer().sort(tests))).toEqual([
      "Z.e2e-spec.ts",
      "a.e2e-spec.ts",
      "b.e2e-spec.ts",
      "c.e2e-spec.ts",
      "walk-in.e2e-spec.ts",
    ]);
    expect(names(new PathSequencer().sort([...tests].reverse()))).toEqual(
      names(new PathSequencer().sort(tests)),
    );
  });

  it("keys on the repo-relative path, not the absolute one", () => {
    // Outside the repo, "/zzz/…" sorts after the checkout's absolute path wherever it lives
    // ("/Users/…", "/home/runner/…"); repo-relative it is "../…", which sorts first.
    const outside = { path: "/zzz/outside.e2e-spec.ts" };
    expect(names(new PathSequencer().sort([file("a.e2e-spec.ts"), outside]))).toEqual([
      "outside.e2e-spec.ts",
      "a.e2e-spec.ts",
    ]);
  });

  it("refuses --onlyFailures (no results cache) rather than running nothing", () => {
    expect(() => new PathSequencer().allFailedTests(tests)).toThrow(
      /--onlyFailures is not supported/,
    );
  });

  it("--shard is round-robin over that order, and the shards partition the files", () => {
    const seq = new PathSequencer();
    const one = names(seq.shard(tests, { shardIndex: 1, shardCount: 2 }));
    const two = names(seq.shard(tests, { shardIndex: 2, shardCount: 2 }));
    expect(one).toEqual(["Z.e2e-spec.ts", "b.e2e-spec.ts", "walk-in.e2e-spec.ts"]);
    expect(two).toEqual(["a.e2e-spec.ts", "c.e2e-spec.ts"]);
    expect([...one, ...two].sort()).toEqual(names(tests).sort());
  });
});
