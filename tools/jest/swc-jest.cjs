/**
 * The one Jest transform for every package (SWC: fast, and it emits the decorator metadata
 * NestJS dependency injection needs). The server-side workspace packages (core, contracts,
 * base) are mapped to their TypeScript source, so Jest tests never depend on a stale build.
 * The web packages (ui, backoffice) test with Vitest and are not mapped here.
 */
const path = require("node:path");

const root = path.resolve(__dirname, "..", "..");

/**
 * Workers per Jest run: JEST_MAX_WORKERS (a count, or a share such as "50%"), else 2. Every
 * package's Jest runs at once under turbo, and Jest's own default (CPUs − 1 each) piled up
 * memory; a CLI --maxWorkers or --runInBand still wins.
 */
function maxWorkers() {
  const v = process.env.JEST_MAX_WORKERS;
  if (!v) return 2;
  return /^\d+$/.test(v) ? Number(v) : v;
}

/** @param {{ rootDir: string, testMatch?: string[], extra?: object }} opts */
function jestConfig({ rootDir, testMatch = ["<rootDir>/test/**/*.test.ts"], extra = {} }) {
  return {
    rootDir,
    testEnvironment: "node",
    testMatch,
    transform: {
      "^.+\\.(t|j)s$": [
        require.resolve("@swc/jest", { paths: [rootDir, root] }),
        {
          jsc: {
            parser: { syntax: "typescript", decorators: true },
            transform: { legacyDecorator: true, decoratorMetadata: true },
            target: "es2022",
          },
          module: { type: "commonjs" },
        },
      ],
    },
    moduleNameMapper: {
      "^@loan/(core|contracts|base)$": `${root}/packages/$1/src/index.ts`,
    },
    moduleFileExtensions: ["ts", "js", "json"],
    clearMocks: true,
    maxWorkers: maxWorkers(),
    // A worker past this much memory is replaced between test files: smaller heaps, fewer
    // full garbage collections (where Node 24's V8 crashed a worker with SIGSEGV).
    workerIdleMemoryLimit: "512MB",
    ...extra,
  };
}

module.exports = { jestConfig, root };
