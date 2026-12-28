import type { FormEvent } from "react";
import { useState } from "react";
import { ArrowLeft, Link2, LogOut, Pencil, Smartphone, UserPlus, UserX } from "lucide-react";
import type { Me, Person, SignInLink } from "@shared/api";
import { api, useApi, useSubmit } from "@/lib/client";
import { Cover, FormError, Link, LinkPanel, LoadState, Page, Section } from "@/components/common";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";

function RenameForm({ path, name, onSaved, onCancel }: {
  path: string; name: string; onSaved: () => Promise<void>; onCancel: () => void;
}) {
  const { busy, error, submit } = useSubmit();
  function save(e: FormEvent<HTMLFormElement>): void {
    e.preventDefault();
    const next = String(new FormData(e.currentTarget).get("name")).trim();
    void submit(async () => {
      await api("PUT", path, { name: next });
      await onSaved();
    });
  }
  return (
    <form onSubmit={save} className="w-full space-y-2">
      <div className="flex flex-wrap gap-2">
        <input name="name" className="field min-w-40 flex-1" aria-label="New name" defaultValue={name} required maxLength={40}
          autoComplete="off" autoFocus onKeyDown={(e) => { if (e.key === "Escape") onCancel(); }} />
        <span className="flex gap-2">
          <Button disabled={busy}>Save</Button>
          <Button type="button" variant="secondary" disabled={busy} onClick={onCancel}>Cancel</Button>
        </span>
      </div>
      <FormError>{error}</FormError>
    </form>
  );
}

export function People({ me, onRenamed, onSignedOut }: {
  me: Me; onRenamed: () => Promise<void>; onSignedOut: () => Promise<void>;
}) {
  const people = useApi<Person[]>("/users");
  const [shown, setShown] = useState<{ link: SignInLink; note: string }>();
  const [device, setDevice] = useState<SignInLink>();
  /** Whose name is being changed: "me", or a person's id in the list. */
  const [renaming, setRenaming] = useState<string>();
  const { busy, error, submit } = useSubmit();

  async function renamed(): Promise<void> {
    await Promise.all([people.reload(), onRenamed()]);
    setRenaming(undefined);
  }
  const stopRenaming = () => setRenaming(undefined);

  function invite(e: FormEvent<HTMLFormElement>): void {
    e.preventDefault();
    const form = e.currentTarget;
    const name = String(new FormData(form).get("name")).trim();
    void submit(async () => {
      const link = await api<SignInLink>("POST", "/users", { name });
      setShown({ link, note: `Send this to ${name}, or let them scan the code.` });
      form.reset();
      await people.reload();
    });
  }
  const newLink = (p: Person) =>
    submit(async () => setShown({ link: await api("POST", `/users/${p.id}/link`), note: `Send this to ${p.name}, or let them scan the code.` }));
  const revoke = (p: Person) =>
    submit(async () => {
      if (!confirm(`Sign ${p.name} out everywhere? Their expenses stay. You can send a new link later.`)) return;
      await api("DELETE", `/users/${p.id}/access`);
      setShown(undefined);
      await people.reload();
    });

  return (
    <>
      <Cover title="People" nav={<Link href="/" className="flex items-center gap-2"><ArrowLeft className="size-4" />Groups</Link>} />
      <Page>
        {error && <FormError>{error}</FormError>}
        {me.isAdmin && (
          <Section title="Invite someone">
            <form onSubmit={invite} className="flex items-end gap-2 pb-4">
              <div className="grow space-y-2">
                <Label htmlFor="invite-name">Their name</Label>
                <input id="invite-name" name="name" className="field" required maxLength={40} autoComplete="off" />
              </div>
              <Button className="h-11" disabled={busy}><UserPlus />Create invite</Button>
            </form>
            {shown && <LinkPanel key={shown.link.token} {...shown} />}
          </Section>
        )}
        <Section title="Everyone">
          {!people.data ? <LoadState error={people.error} retry={people.reload} /> : (
            <ul className="border-t">
              {people.data.map((p) => renaming === p.id ? (
                <li key={p.id} className="border-b py-2">
                  <RenameForm path={`/users/${p.id}`} name={p.name} onSaved={renamed} onCancel={stopRenaming} />
                </li>
              ) : (
                <li key={p.id} className="flex min-h-14 flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b py-2">
                  <span className="min-w-0 leading-snug break-words">
                    <span className="text-lg font-semibold">{p.name}</span>
                    {!p.joined && <span className="block text-sm text-muted-foreground">not signed in yet</span>}
                  </span>
                  {me.isAdmin && p.id !== me.id && (
                    <span className="flex shrink-0 gap-2">
                      <Button variant="secondary" disabled={busy} aria-label={`Rename ${p.name}`} title="Rename" onClick={() => setRenaming(p.id)}><Pencil /></Button>
                      <Button variant="secondary" disabled={busy} onClick={() => void newLink(p)}><Link2 />New link</Button>
                      {p.joined && <Button variant="danger" disabled={busy} onClick={() => void revoke(p)}><UserX />Remove</Button>}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Section>
        <Section title="Your devices">
          <div className="space-y-4 border-t pt-4">
            {renaming === "me" ? <RenameForm path="/me" name={me.name} onSaved={renamed} onCancel={stopRenaming} /> : (
              <div className="flex items-center justify-between gap-3">
                <p className="min-w-0 break-words">You are signed in as {me.name}.</p>
                <Button variant="secondary" onClick={() => setRenaming("me")}><Pencil />Change name</Button>
              </div>
            )}
            <p>To use another phone or computer, open a one-time link there.</p>
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" disabled={busy} onClick={() => void submit(async () => setDevice(await api("POST", "/me/link")))}><Smartphone />Add a device</Button>
              <Button variant="secondary" disabled={busy} onClick={() => void submit(async () => {
                if (!confirm("Sign out here? You will need a new link to get back in.")) return;
                await api("POST", "/logout");
                await onSignedOut();
              })}><LogOut />Sign out</Button>
            </div>
            {device && <LinkPanel key={device.token} link={device} note="Scan this with your other device, or open the link there. Do not share it: it signs in as you." />}
          </div>
        </Section>
      </Page>
    </>
  );
}
