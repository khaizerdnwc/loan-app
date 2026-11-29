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
      withEnv({ SIMULATION_TIMEOUT_MS: "25000", DB_IDLE_TX_TIMEOUT_MS: "0" }).DB_IDLE_TX_TIMEOUT_MS,
    ).toBe(0);
    // The highest SIMULATION_TIMEOUT_MS (25000) boots with the default idle timeout (30000);
    // an idle timeout below it + 5000 does not.
    expect(withEnv({ SIMULATION_TIMEOUT_MS: "25000" }).DB_IDLE_TX_TIMEOUT_MS).toBe(30_000);
    expect(() =>
      withEnv({ SIMULATION_TIMEOUT_MS: "25000", DB_IDLE_TX_TIMEOUT_MS: "29999" }),
    ).toThrow(/DB_IDLE_TX_TIMEOUT_MS/);
  });
});

describe("the simulators' settings are bounded (a broken mode must reset itself; no endless hang)", () => {
  it("default to a 15-minute reset and a 3 s TIMEOUT, inside the bounds", () => {
    const e = withEnv({});
    expect([e.SIMULATION_AUTO_RESET_MINUTES, e.SIMULATION_TIMEOUT_MS]).toEqual([15, 3000]);
  });

  it("accept the bounds and the values the integration suite and the gate use", () => {
    expect(withEnv({ SIMULATION_AUTO_RESET_MINUTES: "1" }).SIMULATION_AUTO_RESET_MINUTES).toBe(1);
    expect(withEnv({ SIMULATION_AUTO_RESET_MINUTES: "240" }).SIMULATION_AUTO_RESET_MINUTES).toBe(
      240,
    );
    // apps/api/test/support/env.ts and scripts/verify/env.sh set 20 ms.
    expect(withEnv({ SIMULATION_TIMEOUT_MS: "20" }).SIMULATION_TIMEOUT_MS).toBe(20);
    expect(withEnv({ SIMULATION_TIMEOUT_MS: "10" }).SIMULATION_TIMEOUT_MS).toBe(10);
    // The cap boots with every other setting at its default.
    expect(withEnv({ SIMULATION_TIMEOUT_MS: "25000" }).SIMULATION_TIMEOUT_MS).toBe(25_000);
  });

  it.each([
    ["SIMULATION_AUTO_RESET_MINUTES", "0", "must be at least 1"],
    ["SIMULATION_AUTO_RESET_MINUTES", "241", "must be at most 240"],
    ["SIMULATION_AUTO_RESET_MINUTES", "100000", "must be at most 240"],
    ["SIMULATION_AUTO_RESET_MINUTES", "1.5", "must be a whole number of minutes"],
    ["SIMULATION_TIMEOUT_MS", "9", "must be at least 10"],
    ["SIMULATION_TIMEOUT_MS", "25001", "must be at most 25000"],
    ["SIMULATION_TIMEOUT_MS", "30000", "must be at most 25000"],
    ["SIMULATION_TIMEOUT_MS", "2.5", "must be a whole number of milliseconds"],
  ])("refuse %s=%s at boot, saying %s", (name, value, words) => {
    expect(() => withEnv({ [name]: value, DB_IDLE_TX_TIMEOUT_MS: "0" })).toThrow(
      new RegExp(`${name}: ${name} ${words}`),
    );
  });
});

describe("DRAFT_EXPIRY_DAYS (PRD INT-003, configurable)", () => {
  it("defaults to the PRD's 30 days and accepts the bounds", () => {
    expect(withEnv({}).DRAFT_EXPIRY_DAYS).toBe(30);
    expect(withEnv({ DRAFT_EXPIRY_DAYS: "1" }).DRAFT_EXPIRY_DAYS).toBe(1);
    expect(withEnv({ DRAFT_EXPIRY_DAYS: "90" }).DRAFT_EXPIRY_DAYS).toBe(90);
    // An empty value counts as unset (the gate exports every key empty first).
    expect(withEnv({ DRAFT_EXPIRY_DAYS: "" }).DRAFT_EXPIRY_DAYS).toBe(30);
  });

  it.each([
    ["0", "must be at least 1"],
    ["91", "must be at most 90"],
    ["365", "must be at most 90"],
    ["7.5", "must be a whole number of days"],
  ])("refuses DRAFT_EXPIRY_DAYS=%s at boot, saying it %s", (value, words) => {
    expect(() => withEnv({ DRAFT_EXPIRY_DAYS: value })).toThrow(
      new RegExp(`DRAFT_EXPIRY_DAYS: DRAFT_EXPIRY_DAYS ${words}`),
    );
  });
});
