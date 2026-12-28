import { useEffect, useState } from "react";
import { ArrowLeft, Download } from "lucide-react";
import type { Me } from "@shared/api";
import { CATEGORIES } from "@shared/categories";
import type { Category } from "@shared/categories";
import { formatPaise } from "@shared/money";
import { bucketize, filterEntries, PERIODS, rangeFor, toCsv } from "@shared/spending";
import type { DateRange, LedgerEntry, Period, SpendingData } from "@shared/spending";
import { today, useApi } from "@/lib/client";
import { BarList, CATEGORY_INFO } from "@/components/category";
import type { Bar } from "@/components/category";
import { Cover, FormError, Link, LoadState, Page, Section } from "@/components/common";
import { EntryRows, SearchField } from "@/components/search";
import { SpendingChart } from "@/components/SpendingChart";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";

const PERIOD_LABELS: Record<Period, string> = {
  all: "All time", "this-month": "This month", "last-month": "Last month",
  "this-year": "This year", "last-year": "Last year", custom: "Pick dates",
};
const LIST_STEP = 50;

type Filters = {
  search: string; period: Period; from: string; to: string; groupId: string; category: Category | ""; whole: boolean;
};

/** Filters live in the address, so going back or sharing a link with a group member keeps them. */
function readFilters(): Filters {
  const q = new URLSearchParams(location.search);
  const period = q.get("period") as Period;
  const category = q.get("category") as Category;
  return {
    search: q.get("q") ?? "",
    period: PERIODS.includes(period) ? period : "all",
    from: q.get("from") ?? "",
    to: q.get("to") ?? "",
    groupId: q.get("group") ?? "",
    category: CATEGORIES.includes(category) ? category : "",
    whole: q.get("count") === "whole",
  };
}

function writeFilters(f: Filters): void {
  const q = new URLSearchParams();
  if (f.search) q.set("q", f.search);
  if (f.period !== "all") q.set("period", f.period);
  if (f.period === "custom" && f.from) q.set("from", f.from);
  if (f.period === "custom" && f.to) q.set("to", f.to);
  if (f.groupId) q.set("group", f.groupId);
  if (f.category) q.set("category", f.category);
  if (f.whole) q.set("count", "whole");
  history.replaceState(null, "", `/spending${q.size ? `?${q}` : ""}`);
}

function sumBy(entries: LedgerEntry[], keyOf: (e: LedgerEntry) => string, amountOf: (e: LedgerEntry) => number): [string, number][] {
  const totals = new Map<string, number>();
  for (const e of entries) totals.set(keyOf(e), (totals.get(keyOf(e)) ?? 0) + amountOf(e));
  return [...totals].filter(([, amount]) => amount > 0).sort((a, b) => b[1] - a[1]);
}

export function SpendingPage({ me }: { me: Me }) {
  const [filters, setFilters] = useState(readFilters);
  const set = (change: Partial<Filters>) => setFilters((f) => ({ ...f, ...change }));
  useEffect(() => writeFilters(filters), [filters]);

  const range: DateRange = filters.period === "custom"
    ? { from: filters.from || undefined, to: filters.to || undefined } : rangeFor(filters.period, today());
  const backwards = range.from !== undefined && range.to !== undefined && range.from > range.to;
  const query = new URLSearchParams();
  if (range.from && !backwards) query.set("from", range.from);
  if (range.to && !backwards) query.set("to", range.to);
  const { data, error, reload } = useApi<SpendingData>(`/spending?${query}`);
  // Keep the last result on screen while a new date range loads, so the page does not jump.
  const [held, setHeld] = useState(data);
  if (data && data !== held) setHeld(data);

  return (
    <>
      <Cover title="Spending" nav={<Link href="/" className="flex items-center gap-2"><ArrowLeft className="size-4" />Groups</Link>} />
      <Page>
        <FilterBar filters={filters} set={set} groups={held?.groups ?? []} backwards={backwards} />
        {(!held || error) && <LoadState error={error} retry={reload} />}
        {held && !backwards && (
          <div className={`space-y-10 ${data ? "" : "opacity-50"}`} aria-busy={!data}>
            <Results me={me} data={held} filters={filters} range={range} ready={data !== undefined} onWhole={(whole) => set({ whole })} />
          </div>
        )}
      </Page>
    </>
  );
}

function FilterBar({ filters: f, set, groups, backwards }: {
  filters: Filters; set: (change: Partial<Filters>) => void; groups: SpendingData["groups"]; backwards: boolean;
}) {
  return (
    <form className="grid grid-cols-2 gap-3 sm:grid-cols-3" onSubmit={(e) => e.preventDefault()}>
      <div className="col-span-full">
        <SearchField value={f.search} onChange={(search) => set({ search })} placeholder="Name, person, group or amount" />
      </div>
      <div className="col-span-full space-y-2 sm:col-span-1">
        <Label htmlFor="period">When</Label>
        <select id="period" className="field" value={f.period} onChange={(e) => set({ period: e.target.value as Period })}>
          {PERIODS.map((p) => <option key={p} value={p}>{PERIOD_LABELS[p]}</option>)}
        </select>
      </div>
      <div className="space-y-2">
        <Label htmlFor="filter-group">Group</Label>
        <select id="filter-group" className="field" value={f.groupId} onChange={(e) => set({ groupId: e.target.value })}>
          <option value="">All groups</option>
          {groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
        </select>
      </div>
      <div className="space-y-2">
        <Label htmlFor="filter-category">Category</Label>
        <select id="filter-category" className="field" value={f.category} onChange={(e) => set({ category: e.target.value as Category | "" })}>
          <option value="">All categories</option>
          {CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_INFO[c].label}</option>)}
        </select>
      </div>
      {f.period === "custom" && (
        <div className="col-span-full grid grid-cols-2 gap-3">
          <div className="space-y-2">
            <Label htmlFor="from-date">From</Label>
            <input id="from-date" type="date" className="field" value={f.from} onChange={(e) => set({ from: e.target.value })} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="to-date">To</Label>
            <input id="to-date" type="date" className="field" value={f.to} onChange={(e) => set({ to: e.target.value })} />
          </div>
          {backwards && <div className="col-span-full"><FormError>The first date is after the last one.</FormError></div>}
        </div>
      )}
    </form>
  );
}

function Results({ me, data, filters, range, ready, onWhole }: {
  me: Me; data: SpendingData; filters: Filters; range: DateRange; ready: boolean; onWhole: (whole: boolean) => void;
}) {
  const { whole } = filters;
  const entries = filterEntries(data, { groupId: filters.groupId, category: filters.category || undefined, search: filters.search });
  if (entries.length === 0)
    return <p className="border-t pt-4 text-muted-foreground">{data.entries.length ? "Nothing matches these filters." : "No entries in this period."}</p>;

  const expenses = entries.filter((e) => !e.to);
  const shareOf = (e: LedgerEntry, userId: string) => e.shares.find((s) => s.userId === userId)?.amount ?? 0;
  const amountOf = (e: LedgerEntry) => (whole ? e.amount : shareOf(e, me.id));
  const sum = (of: (e: LedgerEntry) => number) => expenses.reduce((total, e) => total + of(e), 0);
  const { unit, buckets } = bucketize(expenses.map((e) => ({ on: e.on, amount: amountOf(e) })).filter((i) => i.amount > 0));

  const byCategory = sumBy(expenses, (e) => e.category!, amountOf).map(([id, amount]): Bar =>
    ({ key: id, label: CATEGORY_INFO[id as Category].label, Icon: CATEGORY_INFO[id as Category].Icon, amount }));
  const byGroup = sumBy(expenses, (e) => e.groupId, amountOf).map(([id, amount]): Bar =>
    ({ key: id, label: data.groups.find((g) => g.id === id)?.name ?? "", amount }));
  const paid = new Map(sumBy(expenses, (e) => e.from, (e) => e.amount));
  const share = new Map(sumBy(expenses.flatMap((e) => e.shares.map((s) => ({ ...e, from: s.userId, amount: s.amount }))), (e) => e.from, (e) => e.amount));
  const byPerson = [...new Set([...share.keys(), ...paid.keys()])]
    .map((id): Bar => ({
      key: id, label: id === me.id ? "You" : data.names[id] ?? "Someone", amount: share.get(id) ?? 0,
      detail: `paid ${formatPaise(paid.get(id) ?? 0)}`,
    }))
    .sort((a, b) => b.amount - a.amount);

  function download(): void {
    const group = filters.groupId ? data.groups.find((g) => g.id === filters.groupId)?.name.replace(/[^\p{L}\p{M}\p{N}]+/gu, "-") : undefined;
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([toCsv(entries, data, me.id)], { type: "text/csv;charset=utf-8" }));
    link.download = `${["hisaab", group, range.from && `from-${range.from}`, range.to && `to-${range.to}`].filter(Boolean).join("-")}.csv`;
    link.click();
    // Safari reads the file after the click returns.
    setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
  }

  return (
    <>
      <div className="flex items-center justify-between gap-4">
        <h2 className="font-display text-2xl">{entries.length} {entries.length === 1 ? "entry" : "entries"}</h2>
        <Button disabled={!ready} onClick={download}><Download />Export CSV</Button>
      </div>
      {expenses.length > 0 && (
        <>
          <dl className="grid grid-cols-3 gap-3 border-y py-4">
            {([["Total spent", sum((e) => e.amount)], ["Your share", sum((e) => shareOf(e, me.id))], ["You paid", paid.get(me.id) ?? 0]] as const).map(([name, amount]) => (
              <div key={name}>
                <dt className="text-sm text-muted-foreground">{name}</dt>
                <dd className="text-[clamp(1rem,4.4vw,1.5rem)] leading-tight font-semibold">{formatPaise(amount)}</dd>
              </div>
            ))}
          </dl>
          <div className="space-y-10">
            <fieldset>
              <legend className="pb-2 text-sm font-medium">Charts show</legend>
              <div className="grid max-w-sm grid-cols-2 gap-1.5">
                {([[false, "Your share"], [true, "Everyone's total"]] as const).map(([value, text]) => (
                  <label key={text} className="tile !min-h-11 !text-sm">
                    <input type="radio" name="count" className="sr-only" checked={whole === value} onChange={() => onWhole(value)} />{text}
                  </label>
                ))}
              </div>
            </fieldset>
            {buckets.length > 1 && <SpendingChart key={`${unit}${buckets.length}`} unit={unit} buckets={buckets} />}
            {byCategory.length > 0
              ? <Section title="By category"><BarList bars={byCategory} /></Section>
              : <p className="text-muted-foreground">You have no share in these expenses. Switch to everyone's total to see them.</p>}
            {!filters.groupId && byGroup.length > 1 && <Section title="By group"><BarList bars={byGroup} /></Section>}
            {byPerson.length > 1 && <Section title="Each person's share"><BarList bars={byPerson} /></Section>}
          </div>
        </>
      )}
      <EntryList me={me} data={data} entries={entries} />
    </>
  );
}

function EntryList({ me, data, entries }: { me: Me; data: SpendingData; entries: LedgerEntry[] }) {
  const [limit, setLimit] = useState(LIST_STEP);
  return (
    <Section title="Entries">
      <EntryRows me={me} data={data} entries={entries.slice(0, limit)} />
      {entries.length > limit && <Button variant="secondary" className="mt-4 w-full" onClick={() => setLimit(limit + LIST_STEP)}>Show more</Button>}
    </Section>
  );
}
