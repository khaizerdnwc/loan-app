/**
 * @fileoverview TypeORM's query logging stays off: it prints failed queries with their parameters.
 *
 * With `logging: ["error"]` (or `true`, `"all"`, `["query"]`…), TypeORM writes every failed query
 * to stdout as `query failed: <SQL> -- PARAMETERS: [...]`. A unique violation on an applicant
 * write, or a statement cancelled by a session timeout, then puts applicant values in the log
 * (AGENTS.md §2.8: no applicant data in logs). `maxQueryExecutionTime` logs slow queries the same
 * way. The problem filter already logs one redacted line per unexpected error (class, SQLSTATE,
 * message with quoted values removed), so TypeORM's own logging adds only the leak.
 *
 * A custom `logger` does the same whatever `logging` says (TypeORM hands it every failed query
 * with its parameters), so a `logger` other than a built-in name (a string) is flagged too.
 *
 * Caught spellings: an object literal's `logging:` / `"logging":` / `["logging"]:` and
 * `maxQueryExecutionTime`, and member writes (`options.logging = …`, `o["logging"] = …`,
 * `o.maxQueryExecutionTime = …`); `logger:` in an object literal that has a TypeORM option key
 * or a spread beside it, or that is passed straight to `new DataSource(…)`, `setOptions(…)` or
 * `Object.assign(…)`, and `….options.logger = …` / `config.logger = …` writes.
 *
 * Scope: any file that imports TypeORM (`typeorm`, `@nestjs/typeorm`) or the shared options
 * (`@loan/base`), tests included: a test that turns logging on prints the same values in CI.
 *
 * Opt out where the rule genuinely does not apply:
 *   // eslint-disable-next-line house/no-typeorm-query-logging -- <why>
 */
import { filenameOf, repoRelative } from "../_app-path.js";

const SOURCES = new Set(["typeorm", "@nestjs/typeorm", "@loan/base"]);

/** TypeORM option keys: an object literal holding one of these is a DataSource's options. */
const TYPEORM_KEYS = new Set([
  "type",
  "url",
  "entities",
  "migrations",
  "migrationsRun",
  "synchronize",
  "logging",
  "extra",
  "database",
  "subscribers",
]);

/** A key's name, for `logging: …`, `"logging": …` and `["logging"]` alike (not `[x]`). */
function keyName(key, computed) {
  if (computed) return key.type === "Literal" ? String(key.value) : null;
  if (key.type === "Identifier") return key.name;
  if (key.type === "Literal") return String(key.value);
  return null;
}

const isFalse = (node) => node.type === "Literal" && node.value === false;
const isString = (node) =>
  (node.type === "Literal" && typeof node.value === "string") ||
  (node.type === "TemplateLiteral" && node.expressions.length === 0);

/**
 * Whether an object literal is handed straight to something that configures TypeORM:
 * `new DataSource({...})`, `x.setOptions({...})`, or `Object.assign(target, {...})`.
 */
function passedToTypeorm(object) {
  const parent = object.parent;
  if (!parent?.arguments?.includes(object)) return false;
  const callee = parent.callee;
  if (parent.type === "NewExpression") {
    return callee.type === "Identifier" && callee.name === "DataSource";
  }
  if (parent.type !== "CallExpression" || callee.type !== "MemberExpression") return false;
  const method = keyName(callee.property, callee.computed);
  if (method === "setOptions") return true;
  return (
    method === "assign" && callee.object.type === "Identifier" && callee.object.name === "Object"
  );
}

/** The name a member's object ends in: `options` for `ds.options`, `config` for `config`. */
function objectName(member) {
  const o = member.object;
  if (o.type === "Identifier") return o.name;
  if (o.type === "MemberExpression" && !o.computed && o.property.type === "Identifier") {
    return o.property.name;
  }
  return null;
}

export default {
  meta: {
    type: "problem",
    docs: {
      description: "Keep TypeORM's query logging off (logging: false, no maxQueryExecutionTime).",
      owner: "security",
      lesson: "security-20261129-typeorm-logs-query-parameters",
    },
    schema: [],
    messages: {
      logger:
        "A custom TypeORM `logger` is handed every failed query with its parameters, whatever " +
        "`logging` says. Leave it unset (or a built-in name with `logging: false`).",
      logging:
        "TypeORM `logging` other than `false` prints failed queries with their parameters " +
        "(applicant data in the log). Set `logging: false`: the problem filter already logs a " +
        "redacted line (class, SQLSTATE) for every unexpected database error.",
      slowQuery:
        "`maxQueryExecutionTime` makes TypeORM log slow queries with their parameters. Remove it; " +
        "measure slow requests with the request log's duration and GET /metrics instead.",
    },
  },
  create(context) {
    const rel = repoRelative(filenameOf(context));
    if (rel.startsWith("packages/eslint-house/")) return {};
    let usesTypeorm = false;
    const found = [];
    return {
      ImportDeclaration(node) {
        if (SOURCES.has(String(node.source.value))) usesTypeorm = true;
      },
      ImportExpression(node) {
        if (node.source.type === "Literal" && SOURCES.has(String(node.source.value))) {
          usesTypeorm = true;
        }
      },
      CallExpression(node) {
        // require("typeorm") in a CommonJS script.
        if (
          node.callee.type === "Identifier" &&
          node.callee.name === "require" &&
          node.arguments[0]?.type === "Literal" &&
          SOURCES.has(String(node.arguments[0].value))
        ) {
          usesTypeorm = true;
        }
      },
      Property(node) {
        // Only object literals: `const { logging } = options` destructures, it configures nothing.
        if (node.parent?.type !== "ObjectExpression") return;
        const name = keyName(node.key, node.computed);
        if (name === "logging") {
          if (!isFalse(node.value)) found.push({ node, messageId: "logging" });
        } else if (name === "maxQueryExecutionTime") {
          found.push({ node, messageId: "slowQuery" });
        } else if (name === "logger" && !isString(node.value)) {
          // Only beside TypeORM options (or a spread of them): other `logger` options (Nest's,
          // the migration lock's) are not TypeORM's.
          const siblings = node.parent.properties;
          const typeormShaped =
            passedToTypeorm(node.parent) ||
            siblings.some(
              (p) =>
                p.type === "SpreadElement" ||
                (p.type === "Property" && TYPEORM_KEYS.has(keyName(p.key, p.computed) ?? "")),
            );
          if (typeormShaped) found.push({ node, messageId: "logger" });
        }
      },
      AssignmentExpression(node) {
        const left = node.left;
        if (left.type !== "MemberExpression") return;
        const name = keyName(left.property, left.computed);
        if (name === "logging") {
          if (!isFalse(node.right)) found.push({ node, messageId: "logging" });
        } else if (name === "maxQueryExecutionTime") {
          found.push({ node, messageId: "slowQuery" });
        } else if (name === "logger" && !isString(node.right)) {
          if (/options|config/i.test(objectName(left) ?? "")) {
            found.push({ node, messageId: "logger" });
          }
        }
      },
      "Program:exit"() {
        if (!usesTypeorm) return;
        for (const f of found) context.report(f);
      },
    };
  },
};
