import { useState } from "react";
import { formatPaise } from "@shared/money";
import type { Bucket, BucketUnit } from "@shared/spending";

const TITLES: Record<BucketUnit, string> = { day: "By day", month: "By month", year: "By year" };

function label(key: string, unit: BucketUnit, long = false): string {
  if (unit === "year") return key;
  const date = new Date(`${unit === "month" ? `${key}-01` : key}T00:00:00`);
  return date.toLocaleDateString("en-IN", unit === "month"
    ? { month: "short", year: long ? "numeric" : "2-digit" }
    : { day: "numeric", month: "short", year: long ? "numeric" : undefined });
}

/** Rounds up to a tidy multiple of a power of ten, so the axis reads in round rupees. */
function niceMax(value: number): number {
  const power = 10 ** Math.floor(Math.log10(value));
  return power * [1, 2, 3, 4, 6, 8, 10].find((n) => n * power >= value)!;
}

const compact = (paise: number): string =>
  (paise / 100).toLocaleString("en-IN", { style: "currency", currency: "INR", notation: "compact", maximumFractionDigits: 1 });

export function SpendingChart({ unit, buckets }: { unit: BucketUnit; buckets: Bucket[] }) {
  const [active, setActive] = useState<number>();
  const max = niceMax(Math.max(1, ...buckets.map((b) => b.amount)));
  const every = Math.ceil(buckets.length / 5);
  const shown = active === undefined ? undefined : buckets[active];
  return (
    <figure>
      <figcaption className="pb-2 text-lg font-semibold">{TITLES[unit]}</figcaption>
      <div className="flex gap-2 pt-12">
        <div aria-hidden="true" className="flex h-44 w-11 shrink-0 flex-col justify-between text-right text-xs text-muted-foreground [&>span]:-my-2">
          <span>{compact(max)}</span><span>{compact(max / 2)}</span><span>₹0</span>
        </div>
        <div className="min-w-0 grow">
          <div className="relative h-44 border-y" onMouseLeave={() => setActive(undefined)}>
            <div className="absolute inset-x-0 top-1/2 border-t" />
            {shown && (
              <div role="status" className="pointer-events-none absolute bottom-full z-10 mb-1.5 rounded-md bg-foreground px-2.5 py-1 text-center text-sm leading-tight whitespace-nowrap text-background"
                style={{ left: `${((active! + 0.5) / buckets.length) * 100}%`, transform: `translateX(-${((active! + 0.5) / buckets.length) * 100}%)` }}>
                <span className="block font-semibold">{formatPaise(shown.amount)}</span>{label(shown.key, unit, true)}
              </div>
            )}
            <div className="relative flex h-full items-stretch">
              {buckets.map((b, i) => (
                <button key={b.key} type="button" aria-label={`${label(b.key, unit, true)}: ${formatPaise(b.amount)}`}
                  className="flex min-w-0 flex-1 items-end justify-center px-px focus-visible:outline-2 focus-visible:outline-foreground"
                  onMouseEnter={() => setActive(i)} onFocus={() => setActive(i)} onBlur={() => setActive(undefined)} onClick={() => setActive(i)}>
                  <span className={`block w-full max-w-6 rounded-t-sm ${active === undefined || active === i ? "bg-foreground" : "bg-foreground/45"}`}
                    style={{ height: `${(b.amount / max) * 100}%`, minHeight: b.amount ? 2 : 0 }} />
                </button>
              ))}
            </div>
          </div>
          <div aria-hidden="true" className="flex pt-1.5 text-xs text-muted-foreground">
            {buckets.map((b, i) => (
              <span key={b.key} className="flex min-w-0 flex-1 justify-center whitespace-nowrap">
                {i % every === Math.floor(every / 2) && <span>{label(b.key, unit)}</span>}
              </span>
            ))}
          </div>
        </div>
      </div>
    </figure>
  );
}
