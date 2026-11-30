import { effectiveAnnualRate, Money, ratePercent } from "../src";

const m = (s: string) => Money.of(s);

describe("the disclosure's effective interest rate (CMP-002)", () => {
  it.each([
    // amount financed, regular, final, instalments, effective rate per year (%)
    ["60000.00", "5720.00", "5720.00", 12, "25.60"], // 1.20% add-on a month over 12 months
    ["150000.00", "8050.00", "8050.00", 24, "25.59"], // 1.20% add-on over 24 months
    ["100000.00", "15785.71", "15785.74", 7, "30.72"], // a final instalment carrying the remainder
    ["50000.00", "50600.00", "50600.00", 1, "14.40"], // one instalment: exactly 1.20% a month
  ])("%s repaid by %s (final %s) over %i months is %s%% a year", (p, reg, fin, n, rate) => {
    expect(effectiveAnnualRate(m(p), m(reg), m(fin), n)).toBe(rate);
  });

  it("a rate exactly on a half rounds up; just below it rounds down", () => {
    // One instalment: 1200 × 576.20 / 48000 = 14.405 exactly; 576.19 gives 14.40475.
    expect(effectiveAnnualRate(m("48000.00"), m("48576.20"), m("48576.20"), 1)).toBe("14.41");
    expect(effectiveAnnualRate(m("48000.00"), m("48576.19"), m("48576.19"), 1)).toBe("14.40");
  });

  it("refuses an amount financed that is not positive, a negative instalment, and no finite rate", () => {
    expect(() => effectiveAnnualRate(m("0.00"), m("100.00"), m("100.00"), 12)).toThrow(/positive/);
    expect(() => effectiveAnnualRate(m("1000.00"), m("-1.00"), m("100.00"), 12)).toThrow(
      /negative/,
    );
    // One instalment of about 10^14 times the amount: a monthly rate beyond the capped bracket.
    expect(() =>
      effectiveAnnualRate(m("0.01"), m("999999999999.99"), m("999999999999.99"), 1),
    ).toThrow(/no finite rate/);
  });

  it("formats a decimal rate as a percentage without floating point", () => {
    expect(ratePercent("0.0120")).toBe("1.20%");
    expect(ratePercent("0.0155")).toBe("1.55%");
    expect(ratePercent("0.00125")).toBe("0.13%");
  });

  it("instalments that repay only the amount financed carry no interest", () => {
    expect(effectiveAnnualRate(m("1200.00"), m("100.00"), m("100.00"), 12)).toBe("0.00");
  });

  it("refuses a number of instalments that is not a whole number of at least 1", () => {
    expect(() => effectiveAnnualRate(m("1000.00"), m("100.00"), m("100.00"), 0)).toThrow();
    expect(() => effectiveAnnualRate(m("1000.00"), m("100.00"), m("100.00"), 1.5)).toThrow();
  });
});
