import type { FormEvent } from "react";
import { ChartPie, Equal, IndianRupee, Percent, Plus, Trash2 } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useState } from "react";
import type { Expense, GroupDetail, Me } from "@shared/api";
import { CATEGORIES, guessCategory } from "@shared/categories";
import type { Category } from "@shared/categories";
import { formatPaise, parseDecimal, splitAmount, toDecimal } from "@shared/money";
import type { SplitType } from "@shared/money";
import { api, today, useSubmit } from "@/lib/client";
import { CATEGORY_INFO } from "@/components/category";
import { FormError, IconPicker } from "@/components/common";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";

type Props = { group: GroupDetail; me: Me; expense?: Expense; loading?: boolean; onDone: () => Promise<void> };
const SPLITS: { type: SplitType; label: string; Icon: LucideIcon }[] = [
  { type: "equal", label: "Equally", Icon: Equal }, { type: "exact", label: "Amounts", Icon: IndianRupee }, { type: "percent", label: "Percent", Icon: Percent },
  { type: "shares", label: "Shares", Icon: ChartPie },
];

const oneShareEach = (group: GroupDetail) => ({ shares: Object.fromEntries(group.members.map((m) => [m.id, "1"])) });

/** Set `loading` while another group is on its way, so nothing is saved to the wrong one. */
export function ExpenseForm({ group, me, expense, loading = false, onDone }: Props) {
  const [description, setDescription] = useState(expense?.description ?? "");
  // Follows the description until someone picks one by hand.
  const [picked, setPicked] = useState<Category | undefined>(expense?.category);
  const category = picked ?? guessCategory(description);
  const [amountText, setAmountText] = useState(expense ? toDecimal(expense.amount) : "");
  const [paidBy, setPaidBy] = useState(expense?.paidBy ?? me.id);
  const [spentOn, setSpentOn] = useState(expense?.spentOn ?? today());
  const [splitType, setSplitType] = useState<SplitType>(expense?.splitType ?? "equal");
  const [included, setIncluded] = useState(() => new Set(expense?.shares.map((s) => s.userId) ?? group.members.map((m) => m.id)));
  // Kept per split type, so switching back and forth does not turn 60% into 60 shares.
  const [allValues, setAllValues] = useState<Partial<Record<SplitType, Record<string, string>>>>(() => ({
    ...oneShareEach(group),
    ...(expense && { [expense.splitType]: Object.fromEntries(expense.shares.map((s) => [s.userId, toDecimal(s.input)])) }),
  }));
  const values = allValues[splitType] ?? {};
  const { busy, error, submit } = useSubmit();

  // A different group has different people. Reset only what depends on them and keep the rest as typed.
  const [groupId, setGroupId] = useState(group.id);
  if (group.id !== groupId) {
    setGroupId(group.id);
    setPaidBy(me.id);
    setIncluded(new Set(group.members.map((m) => m.id)));
    setAllValues(oneShareEach(group));
  }

  const amount = parseDecimal(amountText);
  const split = splitType === "equal"
    ? group.members.filter((m) => included.has(m.id)).map((m) => ({ userId: m.id, value: 0 }))
    : group.members.map((m) => ({ userId: m.id, value: parseDecimal(values[m.id] ?? "") ?? 0 })).filter((s) => s.value > 0);

  let shares = new Map<string, number>();
  let problem: string | undefined;
  if (amount) {
    try {
      shares = new Map(splitAmount(amount, splitType, split).map((s) => [s.userId, s.amount]));
    } catch (e) {
      problem = (e as Error).message;
    }
  }

  function save(e: FormEvent): void {
    e.preventDefault();
    void submit(async () => {
      if (!amount) throw new Error("Enter an amount like 450 or 99.50");
      if (problem) throw new Error(problem);
      const body = { description, category, amount, paidBy, spentOn, splitType, split };
      if (expense) await api("PUT", `/expenses/${expense.id}`, body);
      else await api("POST", `/groups/${group.id}/expenses`, body);
      await onDone();
    });
  }
  function toggle(id: string): void {
    const next = new Set(included);
    if (!next.delete(id)) next.add(id);
    setIncluded(next);
  }

  return (
    <form onSubmit={save} className="space-y-5">
      <div className="space-y-2">
        <Label htmlFor="description">What for</Label>
        <input id="description" className="field" required maxLength={120} autoComplete="off" value={description} onChange={(e) => setDescription(e.target.value)} />
      </div>
      <div className="space-y-2">
        <Label htmlFor="amount">Amount (₹)</Label>
        <input id="amount" className="field !h-14 !text-2xl font-semibold" required inputMode="decimal" autoComplete="off" value={amountText} onChange={(e) => setAmountText(e.target.value)} />
      </div>
      <IconPicker legend="Category" name="category" ids={CATEGORIES} info={CATEGORY_INFO} value={category} onChange={setPicked} className="grid-cols-5" />
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-2">
          <Label htmlFor="paid-by">Paid by</Label>
          <select id="paid-by" className="field" value={paidBy} onChange={(e) => setPaidBy(e.target.value)}>
            {group.members.map((m) => <option key={m.id} value={m.id}>{m.id === me.id ? "You" : m.name}</option>)}
          </select>
        </div>
        <div className="space-y-2">
          <Label htmlFor="spent-on">Date</Label>
          <input id="spent-on" type="date" className="field" required value={spentOn} onChange={(e) => setSpentOn(e.target.value)} />
        </div>
      </div>
      <fieldset>
        <legend className="pb-2 text-sm font-medium">Split</legend>
        <div className="grid grid-cols-4 gap-1.5 pb-2">
          {SPLITS.map((s) => (
            <label key={s.type} className="tile">
              <input type="radio" name="split" className="sr-only" checked={splitType === s.type} onChange={() => setSplitType(s.type)} />
              <s.Icon aria-hidden="true" className="size-5" strokeWidth={1.75} />{s.label}
            </label>
          ))}
        </div>
        {group.members.map((m) => (
          <label key={m.id} className="flex min-h-12 items-center gap-3 border-b py-1">
            {splitType === "equal" && <input type="checkbox" className="size-5 accent-[var(--ink)]" checked={included.has(m.id)} onChange={() => toggle(m.id)} />}
            <span className="grow">
              {m.name}
              {(splitType === "percent" || splitType === "shares") && shares.has(m.id) && (
                <span className="block text-sm text-muted-foreground">{formatPaise(shares.get(m.id)!)}</span>
              )}
            </span>
            {splitType === "equal" && shares.has(m.id) && <span className="text-muted-foreground">{formatPaise(shares.get(m.id)!)}</span>}
            {splitType !== "equal" && (
              <span className="flex items-center gap-1">
                {splitType === "exact" && "₹"}
                <input className="field !w-24 text-right" inputMode="decimal" placeholder="0" aria-label={`${m.name}'s share`} value={values[m.id] ?? ""} onChange={(e) => setAllValues({ ...allValues, [splitType]: { ...values, [m.id]: e.target.value } })} />
                {splitType === "percent" && "%"}
              </span>
            )}
          </label>
        ))}
        {problem && <p className="pt-2 text-sm text-cloth">{problem}</p>}
      </fieldset>
      <FormError>{error}</FormError>
      <div className="sticky -bottom-6 -mx-6 -mb-6 flex gap-2 border-t bg-background px-6 py-3">
        <Button size="lg" className="grow" disabled={busy || loading}>{expense ? "Save changes" : <><Plus />Add expense</>}</Button>
        {expense && (
          <Button type="button" size="lg" variant="danger" disabled={busy} onClick={() => void submit(async () => {
            if (!confirm(`Delete "${expense.description}"? Balances will change for everyone in it.`)) return;
            await api("DELETE", `/expenses/${expense.id}`);
            await onDone();
          })}><Trash2 />Delete</Button>
        )}
      </div>
    </form>
  );
}
