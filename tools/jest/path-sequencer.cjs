/**
 * Runs test files in path order, the same on every machine. Jest's default orders files by
 * cached durations and sizes, so a fresh CI checkout ran the integration files in another
 * order than a developer's machine, and a test that depended on another file's leftovers
 * (EXP-1 after the related-party report) passed locally and failed on the pull request.
 * Used by apps/api/jest.integration.config.js; the files share one database, so the order is
 * part of the result. Standalone (apps/api cannot resolve @jest/test-sequencer under pnpm), so
 * it keeps no results cache: `--onlyFailures` is refused with an error, never run as "nothing
 * failed".
 */
const path = require("node:path");

class PathSequencer {
  /**
   * Paths relative to the repo root, in UTF-16 code-unit order (JS string comparison, the same
   * as byte order for the repo's ASCII paths), so no locale changes the order.
   */
  sort(tests) {
    const root = path.resolve(__dirname, "..", "..");
    const key = (t) => path.relative(root, t.path);
    return [...tests].sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
  }

  /** Nothing is cached: the order never depends on earlier runs. */
  cacheResults() {}

  /** `--onlyFailures` needs the cache this sequencer does not keep; refusing beats running none. */
  allFailedTests() {
    throw new Error(
      "--onlyFailures is not supported for the integration suite (tools/jest/path-sequencer.cjs keeps no results cache); run the failing file by name instead.",
    );
  }

  /**
   * `--shard i/n` (unused today): round-robin over the sorted list, every n-th file from the
   * i-th, unlike Jest's own contiguous split. The shards partition the files.
   */
  shard(tests, { shardIndex, shardCount }) {
    return this.sort(tests).filter((_, i) => i % shardCount === shardIndex - 1);
  }
}

module.exports = PathSequencer;
