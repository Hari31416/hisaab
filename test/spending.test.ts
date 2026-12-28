import { describe, expect, it } from "vitest";
import { bucketize, filterEntries, rangeFor, toCsv } from "../shared/spending";
import type { LedgerEntry, SpendingData } from "../shared/spending";

const entry = (change: Partial<LedgerEntry>): LedgerEntry => ({
  id: "e", groupId: "g1", description: "Dinner", category: "food", amount: 45_050, on: "2026-12-28", from: "a", to: null,
  shares: [{ userId: "a", amount: 22_525 }, { userId: "b", amount: 22_525 }], ...change,
});
const data: SpendingData = {
  groups: [{ id: "g1", name: "Goa" }, { id: "g2", name: "Flat" }],
  names: { a: "Asha", b: "Ravi" },
  entries: [
    entry({ id: "1" }),
    entry({ id: "2", groupId: "g2", description: "Rent", category: "home", amount: 2_000_000 }),
    entry({ id: "3", description: null, category: null, from: "b", to: "a", shares: [] }),
  ],
};
const ids = (filter: Parameters<typeof filterEntries>[1]) => filterEntries(data, filter).map((e) => e.id);

describe("rangeFor", () => {
  it("handles month and year edges", () => {
    expect(rangeFor("last-month", "2027-01-15")).toEqual({ from: "2026-12-01", to: "2026-12-31" });
    expect(rangeFor("last-month", "2028-03-31")).toEqual({ from: "2028-02-01", to: "2028-02-29" });
    expect(rangeFor("this-month", "2026-12-28")).toEqual({ from: "2026-12-01", to: "2026-12-31" });
    expect(rangeFor("last-year", "2027-01-01")).toEqual({ from: "2026-01-01", to: "2026-12-31" });
  });
});

describe("filterEntries", () => {
  it("needs every word, across description, people, group and amount", () => {
    expect(ids({ search: "DINNER goa" })).toEqual(["1"]);
    expect(ids({ search: "dinner flat" })).toEqual([]);
    expect(ids({ search: "450.5" })).toEqual(["1", "3"]);
    expect(ids({ search: "20,000" })).toEqual(["2"]);
    expect(ids({ search: "payment ravi" })).toEqual(["3"]);
    expect(ids({ groupId: "g1", category: "food" })).toEqual(["1"]);
  });
});

describe("bucketize", () => {
  it("fills empty days and switches to months and years", () => {
    expect(bucketize([{ on: "2026-12-30", amount: 5 }, { on: "2027-01-01", amount: 7 }, { on: "2026-12-30", amount: 1 }])).toEqual({
      unit: "day", buckets: [{ key: "2026-12-30", amount: 6 }, { key: "2026-12-31", amount: 0 }, { key: "2027-01-01", amount: 7 }],
    });
    const months = bucketize([{ on: "2026-10-31", amount: 1 }, { on: "2027-02-01", amount: 1 }]);
    expect(months.unit).toBe("month");
    expect(months.buckets.map((b) => b.key)).toEqual(["2026-10", "2026-11", "2026-12", "2027-01", "2027-02"]);
    expect(bucketize([{ on: "2020-01-01", amount: 1 }, { on: "2026-01-01", amount: 1 }]).buckets).toHaveLength(7);
    expect(bucketize([]).buckets).toEqual([]);
  });
});

describe("toCsv", () => {
  it("escapes text and defuses formulas", () => {
    const rows = toCsv([entry({ description: '=SUM(A1), "x"' }), data.entries[2]!], data, "b").split("\r\n");
    expect(rows[1]).toBe(`2026-12-28,Expense,Goa,"'=SUM(A1), ""x""",food,Asha,,450.50,225.25,Asha 225.25; Ravi 225.25`);
    expect(rows[2]).toBe("2026-12-28,Payment,Goa,,,Ravi,Asha,450.50,,");
  });
});
