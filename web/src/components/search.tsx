import { ChartColumn, Search } from "lucide-react";
import type { Me } from "@shared/api";
import { formatPaise } from "@shared/money";
import { filterEntries } from "@shared/spending";
import type { LedgerEntry, SpendingData } from "@shared/spending";
import { useApi } from "@/lib/client";
import { EntryMargin } from "@/components/category";
import { Link, LoadState, Section } from "@/components/common";
import { Button } from "@/components/ui/button";

const MAX_RESULTS = 20;

export function SearchField({ value, onChange, placeholder }: { value: string; onChange: (text: string) => void; placeholder: string }) {
  return (
    <div role="search" className="relative">
      <Search aria-hidden="true" className="pointer-events-none absolute top-3 left-3 size-5 text-muted-foreground" />
      <input type="search" className="field !pl-10" aria-label="Search" placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}

export function EntryRows({ me, data, entries }: { me: Me; data: SpendingData; entries: LedgerEntry[] }) {
  const groupName = (id: string) => data.groups.find((g) => g.id === id)?.name;
  const nameOf = (id: string) => (id === me.id ? "You" : data.names[id] ?? "Someone");
  return (
    <div className="ledger border-t">
      {entries.map((e) => (
        <Link key={e.id} href={`/g/${e.groupId}`} className="ledger-row">
          <EntryMargin category={e.category} on={e.on} />
          <span>
            <span className={`block text-lg leading-snug break-words ${e.to ? "text-credit" : "font-semibold"}`}>
              {e.to ? `${nameOf(e.from)} paid ${e.to === me.id ? "you" : nameOf(e.to)}` : e.description}
            </span>
            <span className="block text-sm text-muted-foreground">{!e.to && `${nameOf(e.from)} paid in `}{groupName(e.groupId)}</span>
          </span>
          <span className="text-lg font-semibold">{formatPaise(e.amount)}</span>
        </Link>
      ))}
    </div>
  );
}

/** Mounted only while something is typed, so the home page does not load every entry up front. */
export function SearchResults({ me, search }: { me: Me; search: string }) {
  const { data, error, reload } = useApi<SpendingData>("/spending?");
  if (!data) return <LoadState error={error} retry={reload} />;
  const found = filterEntries(data, { search });
  if (found.length === 0) return <p className="text-muted-foreground">Nothing matches "{search.trim()}".</p>;
  return (
    <Section
      title={found.length > MAX_RESULTS ? `First ${MAX_RESULTS} of ${found.length}` : `${found.length} found`}
      action={<Button asChild variant="secondary"><Link href={`/spending?${new URLSearchParams({ q: search.trim(), count: "whole" })}`}><ChartColumn />Charts and export</Link></Button>}
    >
      <EntryRows me={me} data={data} entries={found.slice(0, MAX_RESULTS)} />
    </Section>
  );
}
