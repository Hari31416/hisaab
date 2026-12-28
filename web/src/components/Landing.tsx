import type { FormEvent } from "react";
import { useState } from "react";
import { formatPaise, simplifyDebts, splitAmount } from "@shared/money";
import type { Category } from "@shared/categories";
import { navigate } from "@/lib/client";
import { EntryMargin } from "@/components/category";
import { FormError, Link, Spread } from "@/components/common";
import { Button } from "@/components/ui/button";

const FRIENDS = ["Asha", "Kabir", "Meera", "Ravi"];
const SAMPLE: { on: string; what: string; category: Category; paidBy: string; amount: number; sharedBy: string[] }[] = [
  { on: "2026-12-12", what: "Villa, two nights", category: "stay", paidBy: "Asha", amount: 1_800_000, sharedBy: FRIENDS },
  { on: "2026-12-13", what: "Scooter rental", category: "transport", paidBy: "Ravi", amount: 240_000, sharedBy: ["Asha", "Meera", "Ravi"] },
  { on: "2026-12-13", what: "Dinner by the beach", category: "food", paidBy: "Meera", amount: 365_000, sharedBy: FRIENDS },
];

export function Landing() {
  return (
    <Spread cover={
      <>
        <span aria-hidden="true" lang="hi" className="emboss">हिसाब</span>
        <h1 className="relative font-display text-6xl leading-none sm:text-7xl xl:text-8xl">Hisaab</h1>
        <div className="relative max-w-md space-y-8">
          <p className="text-2xl leading-snug sm:text-3xl">Write down who paid. See who owes whom.</p>
          <InviteForm />
          <p><Link href="/setup" className="inline-block py-2.5 underline underline-offset-4">Sign in as admin</Link></p>
        </div>
      </>
    }>
      <SamplePage />
    </Spread>
  );
}

/** For people who copied their link out of a chat app instead of tapping it. */
function InviteForm() {
  const [error, setError] = useState<string>();
  function open(e: FormEvent<HTMLFormElement>): void {
    e.preventDefault();
    const token = /[0-9a-f]{64}(?=\s*$)/.exec(String(new FormData(e.currentTarget).get("link")))?.[0];
    if (token) navigate(`/join#${token}`);
    else setError("That is not a full invite link. Copy it again from the message you were sent.");
  }
  return (
    <form onSubmit={open} className="space-y-2">
      <label htmlFor="invite-link" className="block">Got an invite? Open the link, or paste it here.</label>
      <div className="flex gap-2">
        <input id="invite-link" name="link" className="field !border-white text-foreground" required autoComplete="off" />
        <Button className="bg-white text-cloth hover:bg-white/90">Continue</Button>
      </div>
      {error && <div className="rounded-md bg-background px-3 py-2"><FormError>{error}</FormError></div>}
    </form>
  );
}

function SamplePage() {
  const [shared, setShared] = useState(() => SAMPLE.map((s) => s.sharedBy));

  const net = new Map(FRIENDS.map((f) => [f, 0]));
  const add = (who: string, paise: number) => net.set(who, net.get(who)! + paise);
  SAMPLE.forEach((s, i) => {
    add(s.paidBy, s.amount);
    for (const share of splitAmount(s.amount, "equal", shared[i]!.map((userId) => ({ userId, value: 0 }))))
      add(share.userId, -share.amount);
  });
  const transfers = simplifyDebts([...net].map(([userId, n]) => ({ userId, net: n })));

  function toggle(row: number, friend: string): void {
    setShared(shared.map((list, i) => {
      if (i !== row) return list;
      const next = FRIENDS.filter((f) => (f === friend ? !list.includes(f) : list.includes(f)));
      return next.length ? next : list;
    }));
  }

  return (
    <section className="mx-auto w-full max-w-2xl" aria-labelledby="sample-title">
      <h2 id="sample-title" className="font-display text-3xl sm:text-4xl">A weekend in Goa</h2>
      <p className="pt-1 pb-5 text-muted-foreground">A sample page. Tap a name to change who shared a cost.</p>
      <div className="ledger border-t">
        {SAMPLE.map((s, i) => (
          <div key={s.what} className="ledger-row written !items-start !py-4" style={{ animationDelay: `${i * 90}ms` }}>
            <EntryMargin category={s.category} on={s.on} />
            <div>
              <p className="text-lg leading-snug font-semibold">{s.what}</p>
              <p className="text-sm text-muted-foreground">{s.paidBy} paid</p>
            </div>
            <span className="text-lg font-semibold">{formatPaise(s.amount)}</span>
            <div role="group" aria-label={`Who shared: ${s.what}`} className="col-span-2 col-start-2 flex flex-wrap gap-x-3">
              {FRIENDS.map((f) => (
                <button key={f} type="button" aria-pressed={shared[i]!.includes(f)} className="share-name" onClick={() => toggle(i, f)}>{f}</button>
              ))}
            </div>
          </div>
        ))}
      </div>
      <h3 className="pt-8 pb-2 font-display text-2xl">To settle up</h3>
      <ul aria-live="polite" className="min-h-[9.25rem] border-t">
        {transfers.map((t) => (
          <li key={t.from + t.to} className="flex min-h-12 items-center justify-between gap-4 border-b">
            <span className="text-lg">{t.from} pays {t.to}</span>
            <span className="text-lg font-semibold text-credit">{formatPaise(t.amount)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
