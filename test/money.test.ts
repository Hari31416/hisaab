import { describe, expect, it } from "vitest";
import { guessCategory } from "../shared/categories";
import { MAX_AMOUNT, parseDecimal, simplifyDebts, splitAmount } from "../shared/money";

const people = (...values: number[]) => values.map((value, i) => ({ userId: `u${i}`, value }));
const amounts = (shares: { amount: number }[]) => shares.map((s) => s.amount);

describe("splitAmount", () => {
  it("hands out leftover paise so shares add up", () => {
    expect(amounts(splitAmount(10_000, "equal", people(0, 0, 0)))).toEqual([3334, 3333, 3333]);
    expect(amounts(splitAmount(1, "equal", people(0, 0)))).toEqual([1, 0]);
  });
  it("splits by percent to the paisa, even at the maximum amount", () => {
    expect(amounts(splitAmount(101, "percent", people(5000, 5000)))).toEqual([51, 50]);
    const big = splitAmount(MAX_AMOUNT - 1, "percent", people(3333, 3333, 3334));
    expect(amounts(big).reduce((a, b) => a + b)).toBe(MAX_AMOUNT - 1);
  });
  it("splits by shares, including half shares", () => {
    expect(amounts(splitAmount(10_000, "shares", people(200, 100, 100)))).toEqual([5000, 2500, 2500]);
    expect(amounts(splitAmount(1000, "shares", people(150, 100)))).toEqual([600, 400]);
    const big = splitAmount(MAX_AMOUNT - 1, "shares", people(100_000, 99_999, 7));
    expect(amounts(big).reduce((a, b) => a + b)).toBe(MAX_AMOUNT - 1);
    expect(() => splitAmount(100, "shares", people(0, 0))).toThrow("at least one");
    expect(() => splitAmount(100, "shares", people(100_001))).toThrow("1,000");
  });
  it("rejects splits that do not add up", () => {
    expect(() => splitAmount(100, "exact", people(50, 49))).toThrow("not");
    expect(() => splitAmount(100, "percent", people(5000, 4999))).toThrow("100%");
    expect(() => splitAmount(100, "equal", [])).toThrow();
    expect(() => splitAmount(100, "equal", [...people(0), ...people(0)])).toThrow("once");
  });
});

describe("parseDecimal", () => {
  it("reads money without float errors", () => {
    expect(parseDecimal("1,234.5")).toBe(123_450);
    expect(parseDecimal("0.29")).toBe(29);
    expect(parseDecimal(".5")).toBe(50);
    for (const bad of ["", ".", "1.234", "-5", "abc", "1e3"]) expect(parseDecimal(bad)).toBeNull();
  });
});

describe("simplifyDebts", () => {
  it("collapses a chain into one payment", () => {
    expect(simplifyDebts([{ userId: "a", net: -50 }, { userId: "b", net: 0 }, { userId: "c", net: 50 }]))
      .toEqual([{ from: "a", to: "c", amount: 50 }]);
  });
  it("settles everyone in at most n-1 payments", () => {
    const nets = [-700, 300, 900, -450, -50];
    const left = new Map(nets.map((net, i) => [`u${i}`, net]));
    const transfers = simplifyDebts(nets.map((net, i) => ({ userId: `u${i}`, net })));
    for (const t of transfers) {
      left.set(t.from, left.get(t.from)! + t.amount);
      left.set(t.to, left.get(t.to)! - t.amount);
    }
    expect([...left.values()]).toEqual([0, 0, 0, 0, 0]);
    expect(transfers.length).toBeLessThanOrEqual(4);
  });
});

describe("guessCategory", () => {
  it("matches whole words only, and food before places", () => {
    expect(guessCategory("Hotel dinner")).toBe("food");
    expect(guessCategory("Electricity bill")).toBe("bills");
    expect(guessCategory("Uber to airport")).toBe("transport");
    expect(guessCategory("Villa in Assagao, three nights with breakfast")).toBe("stay");
    expect(guessCategory("Dinner at the hotel")).toBe("food");
    expect(guessCategory("Stuff for the party")).toBe("fun");
    expect(guessCategory("Carpet")).toBe("other");
    expect(guessCategory("")).toBe("other");
  });
});
