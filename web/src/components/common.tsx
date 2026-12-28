import type { ComponentProps, MouseEvent, ReactNode } from "react";
import { useState } from "react";
import { Check, Copy } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { encode } from "uqr";
import { formatPaise } from "@shared/money";
import type { SignInLink } from "@shared/api";
import { navigate } from "@/lib/client";
import { Button } from "@/components/ui/button";

export function Link({ href, onClick, ...props }: ComponentProps<"a"> & { href: string }) {
  function follow(e: MouseEvent<HTMLAnchorElement>): void {
    onClick?.(e);
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    navigate(href);
  }
  return <a href={href} onClick={follow} {...props} />;
}

export function Cover({ title, icon, nav, children }: { title: string; icon?: ReactNode; nav?: ReactNode; children?: ReactNode }) {
  return (
    <header className="cloth">
      <div className="mx-auto max-w-2xl px-4 pt-2">
        {nav && <nav className="flex items-center justify-between gap-4 text-white/90 [&_a]:py-2.5 [&_a:hover]:underline">{nav}</nav>}
        <div className="flex flex-wrap items-end justify-between gap-4 pt-6 pb-6">
          <div className="flex min-w-0 items-center gap-4">
            {icon}
            <h1 className="min-w-0 font-display text-4xl leading-tight break-words sm:text-5xl">{title}</h1>
          </div>
          {children}
        </div>
      </div>
      <div className="stitch" />
      <div className="h-2" />
    </header>
  );
}

/** The open ledger: cover on the left and a page on the right. They stack on small screens. */
export function Spread({ cover, children }: { cover: ReactNode; children: ReactNode }) {
  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
      <header className="cloth relative flex flex-col overflow-hidden lg:sticky lg:top-0 lg:h-dvh">
        <div className="flex grow flex-col justify-between gap-10 px-6 pt-8 pb-8 sm:px-10 lg:overflow-y-auto lg:p-14">{cover}</div>
        <div className="stitch lg:hidden" /><div className="h-2 lg:hidden" />
        <div className="stitch-down absolute inset-y-0 right-3 hidden lg:block" />
      </header>
      <main className="px-4 py-10 sm:px-10 lg:px-14 lg:py-14">{children}</main>
    </div>
  );
}

export const shortDate = (iso: string): string =>
  new Date(`${iso}T00:00:00`).toLocaleDateString("en-IN", {
    day: "numeric", month: "short",
    year: iso.slice(0, 4) === String(new Date().getFullYear()) ? undefined : "2-digit",
  });

export function Page({ children }: { children: ReactNode }) {
  return <main className="mx-auto max-w-2xl space-y-10 px-4 py-8">{children}</main>;
}

export function Section({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section>
      <div className="flex min-h-11 items-center justify-between gap-4 pb-2">
        <h2 className="font-display text-2xl">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

export type IconInfo = { label: string; Icon: LucideIcon };

export function IconPicker<T extends string>({ legend, name, ids, info, value, onChange, className }: {
  legend: string; name: string; ids: readonly T[]; info: Record<T, IconInfo>; value: T; onChange: (id: T) => void; className: string;
}) {
  return (
    <fieldset>
      <legend className="pb-2 text-sm font-medium">{legend}</legend>
      <div className={`grid gap-1.5 ${className}`}>
        {ids.map((id) => {
          const { label, Icon } = info[id];
          return (
            <label key={id} className="tile">
              <input type="radio" name={name} className="sr-only" checked={value === id} onChange={() => onChange(id)} />
              <Icon aria-hidden="true" className="size-5" strokeWidth={1.75} />{label}
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

/** Sign and words carry the meaning. Colour only repeats it. */
export function Net({ paise }: { paise: number }) {
  if (paise === 0) return <span className="text-muted-foreground">settled</span>;
  return (
    <span className={`text-right leading-tight ${paise > 0 ? "text-credit" : "text-cloth"}`}>
      <span className="block text-sm">{paise > 0 ? "gets back" : "owes"}</span>
      <span className="text-lg font-semibold">{formatPaise(Math.abs(paise))}</span>
    </span>
  );
}

export function FormError({ children }: { children?: string }) {
  return children ? <p role="alert" className="font-medium text-cloth">{children}</p> : null;
}

export function LoadState({ error, retry }: { error?: Error; retry: () => void }) {
  if (!error) return <p className="text-muted-foreground">Loading…</p>;
  return (
    <div className="space-y-3">
      <FormError>{error.message}</FormError>
      <Button variant="secondary" onClick={retry}>Try again</Button>
    </div>
  );
}

/** Drawn in the browser, so the link is never sent to a QR service. */
function QrCode({ text }: { text: string }) {
  // Scanners need a blank border of 4 squares.
  const { data, size } = encode(text, { ecc: "M", border: 4 });
  const path = data.flatMap((row, y) => row.map((dark, x) => (dark ? `M${x} ${y}h1v1h-1z` : ""))).join("");
  return (
    <svg role="img" aria-label="QR code for the sign-in link" viewBox={`0 0 ${size} ${size}`} shapeRendering="crispEdges" className="mx-auto w-56 shrink-0 bg-white sm:mx-0 sm:w-48">
      <path d={path} fill="#000" />
    </svg>
  );
}

export function LinkPanel({ link, note }: { link: SignInLink; note: string }) {
  const [copied, setCopied] = useState(false);
  // The token sits after #, so browsers never send it in a request line or to server logs.
  const url = `${location.origin}/join#${link.token}`;
  async function copy(): Promise<void> {
    await navigator.clipboard.writeText(url);
    setCopied(true);
  }
  return (
    <div className="flex flex-col gap-3 border-l-4 border-cloth bg-white p-4 sm:flex-row sm:items-center">
      <QrCode text={url} />
      <div className="min-w-0 grow space-y-2">
        <p>{note}</p>
        <div className="flex gap-2">
          <input className="field" readOnly value={url} aria-label="Sign-in link" onFocus={(e) => e.target.select()} />
          <Button className="h-11" onClick={() => void copy().catch(() => setCopied(false))}>{copied ? <><Check />Copied</> : <><Copy />Copy</>}</Button>
        </div>
        <p className="text-sm text-muted-foreground">
          Works once. Expires {new Date(link.expiresAt).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}.
        </p>
      </div>
    </div>
  );
}
