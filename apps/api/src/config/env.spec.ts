import { env, resetEnvForTests } from "./env";

const saved = { ...process.env };

function withEnv(values: Record<string, string | undefined>) {
  process.env = {
    DATABASE_URL: "postgres://u:p@127.0.0.1:5432/x_test",
    JWT_SECRET: "test-dummy-secret-at-least-32-characters-long",
  };
  for (const [key, value] of Object.entries(values)) {
    if (value !== undefined) process.env[key] = value;
  }
  resetEnvForTests();
  return env();
}

afterEach(() => {
  process.env = { ...saved };
  resetEnvForTests();
});

describe("SWAGGER_ENABLED (H-1: Swagger is an explicit opt-in)", () => {
  it.each([
    ["unset", undefined],
    ["blank", ""],
    ["false", "false"],
  ])("is off when %s, even with NODE_ENV unset (which defaults to development)", (_l, value) => {
    const e = withEnv({ SWAGGER_ENABLED: value });
    expect(e.NODE_ENV).toBe("development");
    expect(e.SWAGGER_ENABLED).toBe(false);
  });

  it('is on only when set to "true"', () => {
    expect(withEnv({ SWAGGER_ENABLED: "true" }).SWAGGER_ENABLED).toBe(true);
  });

  it("refuses any other value at boot", () => {
    expect(() => withEnv({ SWAGGER_ENABLED: "yes" })).toThrow(/SWAGGER_ENABLED/);
  });
});

describe("DB_*_TIMEOUT_MS (DB-1: Postgres session timeouts)", () => {
  it("default to 15 s per statement, 5 s per lock wait, 30 s idle in a transaction", () => {
    const e = withEnv({});
    expect([e.DB_STATEMENT_TIMEOUT_MS, e.DB_LOCK_TIMEOUT_MS, e.DB_IDLE_TX_TIMEOUT_MS]).toEqual([
      15_000, 5_000, 30_000,
    ]);
  });

  it("take 0 to switch one off, and refuse negatives, fractions and more than 10 minutes", () => {
    expect(withEnv({ DB_LOCK_TIMEOUT_MS: "0" }).DB_LOCK_TIMEOUT_MS).toBe(0);
    for (const bad of ["-1", "1.5", "600001", "soon"]) {
      expect(() => withEnv({ DB_STATEMENT_TIMEOUT_MS: bad })).toThrow(/DB_STATEMENT_TIMEOUT_MS/);
    }
  });

  it("refuse an idle-in-transaction timeout a provider wait inside a booking could reach", () => {
    // A booking waits on screening, core and disbursement inside its transaction, each at
    // most SIMULATION_TIMEOUT_MS: the session must outlast that by at least 5 s.
    expect(() => withEnv({ SIMULATION_TIMEOUT_MS: "3000", DB_IDLE_TX_TIMEOUT_MS: "7999" })).toThrow(
      /DB_IDLE_TX_TIMEOUT_MS must be 0 or at least SIMULATION_TIMEOUT_MS \+ 5000/,
    );
    expect(
      withEnv({ SIMULATION_TIMEOUT_MS: "3000", DB_IDLE_TX_TIMEOUT_MS: "8000" })
        .DB_IDLE_TX_TIMEOUT_MS,
    ).toBe(8000);
    expect(
      withEnv({ SIMULATION_TIMEOUT_MS: "60000", DB_IDLE_TX_TIMEOUT_MS: "0" }).DB_IDLE_TX_TIMEOUT_MS,
    ).toBe(0);
    expect(() => withEnv({ SIMULATION_TIMEOUT_MS: "30000" })).toThrow(/DB_IDLE_TX_TIMEOUT_MS/);
  });
});
