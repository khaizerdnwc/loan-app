import type { DataSource } from "typeorm";
import { getMetadataArgsStorage } from "typeorm";
import { DataAccessRepository, READ_TABLES } from "../../src/privacy/data-access.repository";

/** The table an entity class maps to, from TypeORM's own metadata. */
const tableOf = (entity: unknown): string => {
  const t = getMetadataArgsStorage().tables.find((x) => x.target === entity);
  if (!t?.name) throw new Error("not an entity");
  return t.name;
};

/**
 * A stand-in database: every read answers one row tagged with the table it came from, so the
 * test can see which table landed in which field of the result.
 */
function fakeDataSource(): { ds: DataSource; queried: Set<string> } {
  const queried = new Set<string>();
  const row = (table: string) => ({ id: `${table}-1`, __table: table, caseId: "loan_case-1" });
  const manager = {
    query: async () => undefined,
    getRepository: (entity: unknown) => {
      const table = tableOf(entity);
      const builder = {
        innerJoin: () => builder,
        where: () => builder,
        orWhere: () => builder,
        orderBy: () => builder,
        addOrderBy: () => builder,
        getMany: async () => {
          queried.add(table);
          return [row(table)];
        },
      };
      return {
        findOneBy: async () => {
          queried.add(table);
          return row(table);
        },
        find: async () => {
          queried.add(table);
          return [row(table)];
        },
        createQueryBuilder: () => builder,
      };
    },
  };
  const ds = {
    transaction: (_isolation: string, run: (m: typeof manager) => Promise<unknown>) => run(manager),
  } as unknown as DataSource;
  return { ds, queried };
}

describe("the access file reads every table it lists (CMP-004, DSR-4)", () => {
  it("each READ_TABLES entry is queried and lands in the field it names", async () => {
    const { ds, queried } = fakeDataSource();
    const result = await new DataAccessRepository(ds).read("APL-X");
    if (!result) throw new Error("the applicant should be read");
    const read = result;
    for (const [table, field] of Object.entries(READ_TABLES)) {
      expect({ table, queried: queried.has(table) }).toEqual({ table, queried: true });
      const landed =
        field === "applicant"
          ? [(read.applicant as unknown as { __table: string }).__table]
          : (read.holdings[field] as unknown as { __table: string }[]).map((r) => r.__table);
      expect({ table, landed }).toEqual({ table, landed: [table] });
    }
  });

  it("an unknown applicant reads nothing more", async () => {
    const { ds } = fakeDataSource();
    const repo = new DataAccessRepository({
      transaction: (_i: string, run: (m: unknown) => Promise<unknown>) =>
        run({
          query: async () => undefined,
          getRepository: () => ({ findOneBy: async () => null }),
        }),
    } as unknown as DataSource);
    expect(await repo.read("APL-NOBODY")).toBeNull();
    expect(ds).toBeDefined();
  });
});
