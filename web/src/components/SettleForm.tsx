import type { FormEvent } from "react";
import type { GroupDetail, Me } from "@shared/api";
import { parseDecimal, toDecimal } from "@shared/money";
import type { Transfer } from "@shared/money";
import { api, today, useSubmit } from "@/lib/client";
import { FormError } from "@/components/common";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";

type Props = { group: GroupDetail; me: Me; transfer?: Transfer; onDone: () => Promise<void> };

export function SettleForm({ group, me, transfer, onDone }: Props) {
  const { busy, error, submit } = useSubmit();
  const options = group.members.map((m) => <option key={m.id} value={m.id}>{m.id === me.id ? "You" : m.name}</option>);
  function save(e: FormEvent<HTMLFormElement>): void {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    void submit(async () => {
      const amount = parseDecimal(String(form.get("amount")));
      if (!amount) throw new Error("Enter an amount like 450 or 99.50");
      await api("POST", `/groups/${group.id}/settlements`, { from: form.get("from"), to: form.get("to"), paidOn: form.get("paidOn"), amount });
      await onDone();
    });
  }
  return (
    <form onSubmit={save} className="space-y-5">
      <p className="text-muted-foreground">This records money already sent. It does not move any.</p>
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-2">
          <Label htmlFor="from">Who paid</Label>
          <select id="from" name="from" className="field" defaultValue={transfer?.from ?? me.id}>{options}</select>
        </div>
        <div className="space-y-2">
          <Label htmlFor="to">Who received</Label>
          <select id="to" name="to" className="field" defaultValue={transfer?.to ?? group.members.find((m) => m.id !== me.id)?.id}>{options}</select>
        </div>
        <div className="space-y-2">
          <Label htmlFor="settle-amount">Amount (₹)</Label>
          <input id="settle-amount" name="amount" className="field" required inputMode="decimal" autoComplete="off" defaultValue={transfer ? toDecimal(transfer.amount) : ""} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="paid-on">Date</Label>
          <input id="paid-on" name="paidOn" type="date" className="field" required defaultValue={today()} />
        </div>
      </div>
      <FormError>{error}</FormError>
      <Button size="lg" className="w-full" disabled={busy}>Record payment</Button>
    </form>
  );
}
