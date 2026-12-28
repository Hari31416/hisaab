import type { Category } from "./categories";
import { formatPaise } from "./money";

export type LedgerEntry = {
  id: string;
  groupId: string;
  /** Description and category are null for a payment between two people. */
  description: string | null;
  category: Category | null;
  amount: number;
  on: string;
  from: string;
  to: string | null;
  shares: { userId: string; amount: number }[];
};
export type SpendingData = {
  groups: { id: string; name: string }[];
  names: Record<string, string>;
  entries: LedgerEntry[];
};

export const PERIODS = ["all", "this-month", "last-month", "this-year", "last-year", "custom"] as const;
export type Period = (typeof PERIODS)[number];
export type DateRange = { from?: string; to?: string };

const iso = (year: number, month: number, day: number): string =>
  new Date(Date.UTC(year, month, day)).toISOString().slice(0, 10);

/** Both ends are included. `today` is the viewer's own date, not the server's. */
export function rangeFor(period: Exclude<Period, "custom">, today: string): DateRange {
  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(5, 7)) - 1;
  switch (period) {
    case "all": return {};
    case "this-month": return { from: iso(year, month, 1), to: iso(year, month + 1, 0) };
    case "last-month": return { from: iso(year, month - 1, 1), to: iso(year, month, 0) };
    case "this-year": return { from: iso(year, 0, 1), to: iso(year, 11, 31) };
    case "last-year": return { from: iso(year - 1, 0, 1), to: iso(year - 1, 11, 31) };
  }
}

export type EntryFilter = { groupId?: string; category?: Category; search?: string };

/** Every search word must appear somewhere: description, category, group, a person or the amount. */
export function filterEntries(data: SpendingData, filter: EntryFilter): LedgerEntry[] {
  const groupNames = new Map(data.groups.map((g) => [g.id, g.name]));
  const words = (filter.search ?? "").toLowerCase().split(/\s+/).filter(Boolean);
  return data.entries.filter((e) => {
    if (filter.groupId && e.groupId !== filter.groupId) return false;
    if (filter.category && e.category !== filter.category) return false;
    if (words.length === 0) return true;
    const text = [
      e.description ?? "payment", e.category, groupNames.get(e.groupId), data.names[e.from], e.to && data.names[e.to],
      e.amount / 100, formatPaise(e.amount),
    ].join(" ").toLowerCase();
    return words.every((w) => text.includes(w));
  });
}

export type Bucket = { key: string; amount: number };
export type BucketUnit = "day" | "month" | "year";

/** Totals per day, month or year from the first item to the last, with the empty ones filled in. */
export function bucketize(items: { on: string; amount: number }[]): { unit: BucketUnit; buckets: Bucket[] } {
  if (items.length === 0) return { unit: "day", buckets: [] };
  const dates = items.map((i) => i.on).sort();
  const first = dates[0]!;
  const last = dates[dates.length - 1]!;
  const days = (Date.parse(last) - Date.parse(first)) / 86_400_000;
  const unit: BucketUnit = days <= 45 ? "day" : days <= 366 * 3 ? "month" : "year";
  const length = { day: 10, month: 7, year: 4 }[unit];

  const totals = new Map<string, number>();
  for (const i of items) totals.set(i.on.slice(0, length), (totals.get(i.on.slice(0, length)) ?? 0) + i.amount);
  const buckets: Bucket[] = [];
  const [y, m, d] = first.split("-").map(Number) as [number, number, number];
  for (let step = 0; ; step++) {
    const key = (unit === "day" ? iso(y, m - 1, d + step) : unit === "month" ? iso(y, m - 1 + step, 1) : iso(y + step, 0, 1))
      .slice(0, length);
    buckets.push({ key, amount: totals.get(key) ?? 0 });
    if (key >= last.slice(0, length)) return { unit, buckets };
  }
}

/** Quotes a cell, and stops spreadsheets from running typed text as a formula. */
function cell(value: string | number): string {
  if (typeof value === "number") return String(value);
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

export function toCsv(entries: LedgerEntry[], data: SpendingData, me: string): string {
  const groupNames = new Map(data.groups.map((g) => [g.id, g.name]));
  const rupees = (paise: number): string => (paise / 100).toFixed(2);
  const rows: (string | number)[][] = [
    ["Date", "Type", "Group", "Description", "Category", "Paid by", "Paid to", "Amount (INR)", "Your share (INR)", "Split"],
    ...entries.map((e) => [
      e.on,
      e.to ? "Payment" : "Expense",
      groupNames.get(e.groupId) ?? "",
      e.description ?? "",
      e.category ?? "",
      data.names[e.from] ?? "",
      e.to ? data.names[e.to] ?? "" : "",
      rupees(e.amount),
      e.to ? "" : rupees(e.shares.find((s) => s.userId === me)?.amount ?? 0),
      e.shares.map((s) => `${data.names[s.userId] ?? ""} ${rupees(s.amount)}`).join("; "),
    ]),
  ];
  // The BOM makes Excel read names in Hindi and other scripts correctly.
  return `\uFEFF${rows.map((r) => r.map(cell).join(",")).join("\r\n")}\r\n`;
}
