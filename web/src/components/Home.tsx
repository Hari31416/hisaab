import type { ReactNode } from "react";
import { useState } from "react";
import { ChartColumn, Plus, UserPlus, Users } from "lucide-react";
import type { GroupDetail, HomeData, Me, Person } from "@shared/api";
import { formatPaise } from "@shared/money";
import { navigate, useApi } from "@/lib/client";
import { Link, LoadState, Net, Section, Spread } from "@/components/common";
import { EntryMargin } from "@/components/category";
import { ExpenseForm } from "@/components/ExpenseForm";
import { GroupBadge, GroupForm } from "@/components/GroupForm";
import { SearchField, SearchResults } from "@/components/search";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";

export function Home({ me }: { me: Me }) {
  const { data: home, error, reload } = useApi<HomeData>("/home");
  const [open, setOpen] = useState<"group" | "expense">();
  const started = home !== undefined && home.groups.length > 0;
  const total = home?.groups.reduce((sum, g) => sum + g.net, 0) ?? 0;

  return (
    <Spread cover={
      <>
        <div className="flex items-center justify-between gap-4">
          <p className="font-display text-3xl">Hisaab</p>
          <nav className="flex gap-4 [&_a]:flex [&_a]:items-center [&_a]:gap-1.5 [&_a]:py-2.5 [&_a]:underline-offset-4 [&_a:hover]:underline">
            {started && <Link href="/spending"><ChartColumn className="size-5" />Spending</Link>}
            <Link href="/people"><Users className="size-5" />People</Link>
          </nav>
        </div>
        <div className="space-y-7">
          <h1>
            <span className="block text-xl">
              {!started ? `Hello, ${me.name.split(" ")[0]}` : total > 0 ? "You get back" : total < 0 ? "You owe" : "Across your groups"}
            </span>
            <span className="block font-display text-[clamp(2.75rem,5vw,5rem)] leading-tight">
              {!home ? "\u00a0" : !started ? "A fresh ledger" : total === 0 ? "All settled" : formatPaise(Math.abs(total))}
            </span>
          </h1>
          {started && (
            <Button size="lg" className="w-full bg-white text-cloth hover:bg-white/90 sm:w-auto" onClick={() => setOpen("expense")}><Plus />Add expense</Button>
          )}
        </div>
      </>
    }>
      <div className="mx-auto max-w-2xl space-y-10">
        {!home ? <LoadState error={error} retry={reload} />
          : !started ? <FirstSteps me={me} onNewGroup={() => setOpen("group")} />
          : <Overview me={me} home={home} onNewGroup={() => setOpen("group")} />}
      </div>
      <Dialog open={open !== undefined} onOpenChange={(next) => !next && setOpen(undefined)}>
        <DialogContent aria-describedby={undefined} className="max-h-[92dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="font-display text-2xl font-normal">{open === "group" ? "New group" : "Add expense"}</DialogTitle>
          </DialogHeader>
          {open === "group" && <GroupForm me={me} />}
          {open === "expense" && home && (
            <QuickExpense me={me} home={home} onDone={async () => { setOpen(undefined); await reload(); }} />
          )}
        </DialogContent>
      </Dialog>
    </Spread>
  );
}

function Overview({ me, home, onNewGroup }: { me: Me; home: HomeData; onNewGroup: () => void }) {
  const groupName = (id: string) => home.groups.find((g) => g.id === id)?.name;
  const nameOf = (id: string) => (id === me.id ? "You" : home.names[id] ?? "Someone");
  const [search, setSearch] = useState("");
  const field = home.recent.length > 0 && <SearchField value={search} onChange={setSearch} placeholder="Search all your entries" />;
  if (search.trim()) return <>{field}<SearchResults me={me} search={search} /></>;
  return (
    <>
      {field}
      {home.transfers.length > 0 && (
        <Section title="Yours to settle">
          <div className="border-t">
            {home.transfers.map((t) => (
              <Link key={t.groupId + t.from + t.to} href={`/g/${t.groupId}`} className="ledger-row !grid-cols-[minmax(0,1fr)_auto]">
                <span className="!text-lg !leading-snug !text-foreground">
                  {t.from === me.id ? <>You pay <strong>{nameOf(t.to)}</strong></> : <><strong>{nameOf(t.from)}</strong> pays you</>}
                  <span className="block text-sm text-muted-foreground">{groupName(t.groupId)}</span>
                </span>
                <span className={`text-lg font-semibold ${t.from === me.id ? "text-cloth" : "text-credit"}`}>{formatPaise(t.amount)}</span>
              </Link>
            ))}
          </div>
        </Section>
      )}
      <Section title="Groups" action={<Button variant="secondary" onClick={onNewGroup}><Plus />New group</Button>}>
        <div className="border-t">
          {home.groups.map((g) => (
            <Link key={g.id} href={`/g/${g.id}`} className="ledger-row !grid-cols-[auto_minmax(0,1fr)_auto] !gap-x-4">
              <GroupBadge icon={g.icon} />
              <span className="text-lg leading-snug">
                <span className="font-semibold break-words">{g.name}</span>
                <span className="block truncate text-sm text-muted-foreground">
                  {g.memberIds.length === 1 ? "Just you" : ["You", ...g.memberIds.filter((id) => id !== me.id).map(nameOf)].join(", ")}
                </span>
              </span>
              <Net paise={g.net} />
            </Link>
          ))}
        </div>
      </Section>
      <Section title="Latest entries">
        {home.recent.length === 0 ? <p className="border-t pt-4 text-muted-foreground">Nothing written down yet. Add the first expense.</p> : (
          <div className="ledger border-t">
            {home.recent.map((e) => (
              <Link key={e.id} href={`/g/${e.groupId}`} className="ledger-row">
                <EntryMargin category={e.category} on={e.on} />
                <span>
                  <span className={`block text-lg leading-snug break-words ${e.description ? "font-semibold" : "text-credit"}`}>
                    {e.description ?? `${nameOf(e.from)} paid ${e.to === me.id ? "you" : nameOf(e.to!)}`}
                  </span>
                  <span className="block text-sm text-muted-foreground">{e.description && `${nameOf(e.from)} paid in `}{groupName(e.groupId)}</span>
                </span>
                <span className="text-right leading-tight">
                  <span className="block text-lg font-semibold">{formatPaise(e.amount)}</span>
                  {e.description && e.mine !== 0 && (
                    <span className={`text-sm ${e.mine > 0 ? "text-credit" : "text-cloth"}`}>you {e.mine > 0 ? "lent" : "owe"} {formatPaise(Math.abs(e.mine))}</span>
                  )}
                </span>
              </Link>
            ))}
          </div>
        )}
      </Section>
    </>
  );
}

function FirstSteps({ me, onNewGroup }: { me: Me; onNewGroup: () => void }) {
  const people = useApi<Person[]>("/users");
  const others = people.data?.filter((p) => p.id !== me.id) ?? [];
  const steps: { title: string; detail: ReactNode; action?: ReactNode }[] = [
    {
      title: "Start a group",
      detail: "One for each trip, flat or running tab. You can add more people later.",
      action: <Button variant={me.isAdmin && others.length === 0 ? "secondary" : "default"} onClick={onNewGroup}><Plus />New group</Button>,
    },
    { title: "Write down what you spend", detail: "Say who paid and who shared it. Split it equally, by amount, by percent or by shares." },
    { title: "Settle up", detail: "Hisaab works out the fewest payments that clear everyone, and you tick them off as they happen." },
  ];
  if (me.isAdmin)
    steps.unshift({
      title: "Invite your friends",
      detail: others.length ? `Invited so far: ${others.map((p) => p.name).join(", ")}.` : "Type a name, get a one-time link, and send it to them on any chat app.",
      action: <Button variant={others.length ? "secondary" : "default"} onClick={() => navigate("/people")}><UserPlus />{others.length ? "Invite more" : "Invite friends"}</Button>,
    });
  return (
    <section>
      <h2 className="pb-4 font-display text-3xl sm:text-4xl">Getting started</h2>
      <ol className="ledger border-t">
        {steps.map((s, i) => (
          <li key={s.title} className="ledger-row written !items-start !py-5" style={{ animationDelay: `${i * 90}ms` }}>
            <span className="font-display !text-3xl !leading-none !text-cloth">{i + 1}</span>
            <div className="col-span-2 space-y-3">
              <div>
                <h3 className="text-xl leading-snug font-semibold">{s.title}</h3>
                <p className="max-w-md text-muted-foreground">{s.detail}</p>
              </div>
              {s.action}
            </div>
          </li>
        ))}
      </ol>
      {!me.isAdmin && <p className="pt-4 text-muted-foreground">If a friend already has a group, ask them to add you. It will show up here.</p>}
    </section>
  );
}

function QuickExpense({ me, home, onDone }: { me: Me; home: HomeData; onDone: () => Promise<void> }) {
  const [groupId, setGroupId] = useState(home.recent[0]?.groupId ?? home.groups[0]!.id);
  const { data, error, reload } = useApi<GroupDetail>(`/groups/${groupId}`);
  // Keep showing the previous group until the new one arrives, so the form does not collapse and jump.
  const [group, setGroup] = useState(data);
  if (data && data !== group) setGroup(data);
  return (
    <div className="space-y-5">
      {home.groups.length > 1 && (
        <div className="space-y-2">
          <Label htmlFor="expense-group">Group</Label>
          <select id="expense-group" className="field" value={groupId} onChange={(e) => setGroupId(e.target.value)}>
            {home.groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
          </select>
        </div>
      )}
      {(!group || error) && <LoadState error={error} retry={reload} />}
      {group && <ExpenseForm group={group} me={me} loading={group.id !== groupId} onDone={onDone} />}
    </div>
  );
}
