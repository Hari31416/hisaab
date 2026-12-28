import { useState } from "react";
import { ArrowLeft, ChartColumn, Check, HandCoins, Pencil, Plus, Trash2, UserPlus } from "lucide-react";
import type { Expense, GroupDetail, Me, Person, Settlement } from "@shared/api";
import { formatPaise } from "@shared/money";
import { filterEntries } from "@shared/spending";
import type { Transfer } from "@shared/money";
import { api, useApi, useSubmit } from "@/lib/client";
import { Cover, FormError, Link, LoadState, Net, Page, Section, shortDate } from "@/components/common";
import { BarList, CATEGORY_INFO, EntryMargin } from "@/components/category";
import { ExpenseForm } from "@/components/ExpenseForm";
import { GroupBadge, GroupForm } from "@/components/GroupForm";
import { SearchField } from "@/components/search";
import { SettleForm } from "@/components/SettleForm";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";

type Open =
  | { kind: "expense"; expense?: Expense }
  | { kind: "settle"; transfer?: Transfer }
  | { kind: "payment"; payment: Settlement }
  | { kind: "members" }
  | { kind: "group" };
const TITLES = { expense: "Add expense", settle: "Record a payment", payment: "Payment", members: "Add someone", group: "Edit group" };

export function Group({ id, me }: { id: string; me: Me }) {
  const { data: group, error, reload } = useApi<GroupDetail>(`/groups/${id}`);
  const [open, setOpen] = useState<Open>();
  const [search, setSearch] = useState("");
  const nav = <Link href="/" className="flex items-center gap-2"><ArrowLeft className="size-4" />Groups</Link>;
  if (!group) return <><Cover title="Hisaab" nav={nav} /><Page><LoadState error={error} retry={reload} /></Page></>;

  const nameOf = (userId: string) => (userId === me.id ? "You" : group.members.find((m) => m.id === userId)?.name ?? "Someone");
  const entries = [
    ...group.expenses.map((e) => ({ on: e.spentOn, at: e.createdAt, expense: e, payment: undefined })),
    ...group.settlements.map((s) => ({ on: s.paidOn, at: s.createdAt, expense: undefined, payment: s })),
  ].sort((a, b) => b.on.localeCompare(a.on) || b.at.localeCompare(a.at));
  const matches = new Set(filterEntries({
    groups: [], names: Object.fromEntries(group.members.map((m) => [m.id, m.name])),
    entries: [
      ...group.expenses.map((e) => ({ ...e, groupId: id, on: e.spentOn, from: e.paidBy, to: null })),
      ...group.settlements.map((s) => ({ ...s, groupId: id, on: s.paidOn, description: null, category: null, shares: [] })),
    ],
  }, { search }).map((e) => e.id));
  const visible = entries.filter((e) => matches.has((e.expense ?? e.payment).id));
  async function done(): Promise<void> {
    setOpen(undefined);
    await reload();
  }

  return (
    <>
      <Cover
        title={group.name}
        icon={<GroupBadge icon={group.icon} className="size-13 bg-white text-cloth" />}
        nav={<>{nav}<button className="flex items-center gap-2 py-2.5 hover:underline" onClick={() => setOpen({ kind: "group" })}><Pencil className="size-4" />Edit group</button></>}
      >
        <Button size="lg" className="w-full bg-white text-cloth hover:bg-white/90 sm:w-auto" onClick={() => setOpen({ kind: "expense" })}><Plus />Add expense</Button>
      </Cover>
      <Page>
        {error && <FormError>{error.message}</FormError>}
        <Section title="Balances" action={<Button variant="secondary" onClick={() => setOpen({ kind: "members" })}><UserPlus />Add someone</Button>}>
          <ul className="border-t">
            {group.members.map((m) => (
              <li key={m.id} className="flex min-h-12 items-center justify-between gap-4 border-b py-1">
                <span className="text-lg">{m.id === me.id ? `${m.name} (you)` : m.name}</span><Net paise={m.net} />
              </li>
            ))}
          </ul>
        </Section>

        {group.members.length > 1 && (
          <Section title="Settle up" action={<Button variant="secondary" onClick={() => setOpen({ kind: "settle" })}><HandCoins />Record payment</Button>}>
            <ul className="border-t">
              {group.transfers.length === 0 && <li className="pt-4 text-muted-foreground">Everyone is settled.</li>}
              {group.transfers.map((t) => (
                <li key={t.from + t.to} className="flex min-h-14 items-center justify-between gap-4 border-b py-2">
                  <span>{nameOf(t.from)} {t.from === me.id ? "pay" : "pays"} {t.to === me.id ? "you" : nameOf(t.to)} <strong>{formatPaise(t.amount)}</strong></span>
                  <Button variant="secondary" onClick={() => setOpen({ kind: "settle", transfer: t })}><Check />Mark paid</Button>
                </li>
              ))}
            </ul>
          </Section>
        )}

        {group.spending.length > 0 && (
          <Section title="Spending" action={<Button asChild variant="secondary"><Link href={`/spending?group=${group.id}&count=whole`}><ChartColumn />Charts</Link></Button>}>
            <BarList bars={group.spending.map((s) => ({ key: s.category, amount: s.amount, ...CATEGORY_INFO[s.category] }))} />
          </Section>
        )}

        <Section title="Entries">
          {entries.length === 0 ? <p className="border-t pt-4 text-muted-foreground">Nothing written down yet. Add the first expense.</p> : (
            <>
            <div className="pb-4"><SearchField value={search} onChange={setSearch} placeholder="Search this group" /></div>
            {visible.length === 0 && <p className="text-muted-foreground">Nothing matches "{search.trim()}".</p>}
            <div className="ledger border-t">
              {visible.map(({ on, expense, payment }) => {
                if (payment)
                  return (
                    <button key={payment.id} className="ledger-row" onClick={() => setOpen({ kind: "payment", payment })}>
                      <EntryMargin category={null} on={on} />
                      <span className="text-credit">{nameOf(payment.from)} paid {payment.to === me.id ? "you" : nameOf(payment.to)}</span>
                      <span className="text-credit">{formatPaise(payment.amount)}</span>
                    </button>
                  );
                const mine = (expense.paidBy === me.id ? expense.amount : 0) - (expense.shares.find((s) => s.userId === me.id)?.amount ?? 0);
                return (
                  <button key={expense.id} className="ledger-row" onClick={() => setOpen({ kind: "expense", expense })}>
                    <EntryMargin category={expense.category} on={on} />
                    <span>
                      <span className="block text-lg leading-snug font-semibold break-words">{expense.description}</span>
                      <span className="text-sm text-muted-foreground">{nameOf(expense.paidBy)} paid</span>
                    </span>
                    <span className="text-right leading-tight">
                      <span className="block text-lg font-semibold">{formatPaise(expense.amount)}</span>
                      {mine !== 0 && <span className={`text-sm ${mine > 0 ? "text-credit" : "text-cloth"}`}>you {mine > 0 ? "lent" : "owe"} {formatPaise(Math.abs(mine))}</span>}
                    </span>
                  </button>
                );
              })}
            </div>
            </>
          )}
          {group.truncated && (
            <p className="pt-3 text-sm text-muted-foreground">
              Older entries are not listed or searched here. <Link href={`/spending?${new URLSearchParams({ group: id, count: "whole", q: search.trim() })}`} className="underline">See them all in Spending</Link>. Balances include them.
            </p>
          )}
        </Section>
      </Page>

      <Dialog open={open !== undefined} onOpenChange={(next) => !next && setOpen(undefined)}>
        <DialogContent aria-describedby={undefined} className="max-h-[92dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="font-display text-2xl font-normal">
              {open && (open.kind === "expense" && open.expense ? "Edit expense" : TITLES[open.kind])}
            </DialogTitle>
          </DialogHeader>
          {open?.kind === "expense" && <ExpenseForm group={group} me={me} expense={open.expense} onDone={done} />}
          {open?.kind === "settle" && <SettleForm group={group} me={me} transfer={open.transfer} onDone={done} />}
          {open?.kind === "payment" && (
            <PaymentDetail text={`${nameOf(open.payment.from)} paid ${open.payment.to === me.id ? "you" : nameOf(open.payment.to)} ${formatPaise(open.payment.amount)} on ${shortDate(open.payment.paidOn)}.`} id={open.payment.id} onDone={done} />
          )}
          {open?.kind === "group" && <GroupForm me={me} group={group} onSaved={done} />}
          {open?.kind === "members" && <AddMember group={group} onDone={done} />}
        </DialogContent>
      </Dialog>
    </>
  );
}

function PaymentDetail({ text, id, onDone }: { text: string; id: string; onDone: () => Promise<void> }) {
  const { busy, error, submit } = useSubmit();
  return (
    <div className="space-y-5">
      <p className="text-lg">{text}</p>
      <FormError>{error}</FormError>
      <Button variant="danger" disabled={busy} onClick={() => void submit(async () => {
        await api("DELETE", `/settlements/${id}`);
        await onDone();
      })}><Trash2 />Delete payment</Button>
    </div>
  );
}

function AddMember({ group, onDone }: { group: GroupDetail; onDone: () => Promise<void> }) {
  const people = useApi<Person[]>("/users");
  const { busy, error, submit } = useSubmit();
  if (!people.data) return <LoadState error={people.error} retry={people.reload} />;
  const others = people.data.filter((p) => !group.members.some((m) => m.id === p.id));
  return (
    <div>
      <FormError>{error}</FormError>
      {others.length === 0 && <p>Everyone is already in this group. The admin can invite more people.</p>}
      {others.map((p) => (
        <div key={p.id} className="flex min-h-14 items-center justify-between border-b">
          <span className="text-lg">{p.name}</span>
          <Button variant="secondary" disabled={busy} onClick={() => void submit(async () => {
            await api("POST", `/groups/${group.id}/members`, { userId: p.id });
            await onDone();
          })}><Plus />Add</Button>
        </div>
      ))}
    </div>
  );
}
