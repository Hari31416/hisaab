import type { FormEvent } from "react";
import { useEffect, useState } from "react";
import type { JoinInfo } from "@shared/api";
import { api, navigate, useSubmit } from "@/lib/client";
import { Cover, FormError, LoadState, Page } from "@/components/common";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";

export function Setup({ onSignedIn }: { onSignedIn: () => Promise<void> }) {
  const { busy, error, submit } = useSubmit();
  function save(e: FormEvent<HTMLFormElement>): void {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    void submit(async () => {
      await api("POST", "/setup", { key: form.get("key"), name: String(form.get("name")).trim() || undefined });
      await onSignedIn();
      navigate("/");
    });
  }
  return (
    <>
      <Cover title="Admin" />
      <Page>
        <form onSubmit={save} className="max-w-md space-y-5">
          <div className="space-y-2">
            <Label htmlFor="key">Admin key</Label>
            <input id="key" name="key" type="password" className="field" required autoComplete="current-password" />
            <p className="text-sm text-muted-foreground">The ADMIN_KEY value set on the server.</p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="name">Your name</Label>
            <input id="name" name="name" className="field" maxLength={40} autoComplete="name" />
            <p className="text-sm text-muted-foreground">Needed only the first time, to create the account.</p>
          </div>
          <FormError>{error}</FormError>
          <Button size="lg" disabled={busy}>Sign in</Button>
        </form>
      </Page>
    </>
  );
}

export function Join({ onSignedIn }: { onSignedIn: () => Promise<void> }) {
  const [info, setInfo] = useState<JoinInfo>();
  const check = useSubmit();
  const { busy, error, submit } = useSubmit();
  const token = location.hash.slice(1);
  const load = () => check.submit(async () => setInfo(await api("POST", "/join/check", { token })));
  useEffect(() => void load(), []);

  // Redeemed on a click, not on load, so chat apps that preview links cannot use it up.
  function join(e: FormEvent<HTMLFormElement>): void {
    e.preventDefault();
    const name = new FormData(e.currentTarget).get("name");
    void submit(async () => {
      await api("POST", "/join", { token, name: name === null ? undefined : String(name).trim() });
      await onSignedIn();
      navigate("/");
    });
  }
  return (
    <>
      <Cover title={info && info.name === null ? "Welcome back" : "You're invited"} />
      <Page>
        {!info ? <LoadState error={check.error ? new Error(check.error) : undefined} retry={() => void load()} /> : (
          <form onSubmit={join} className="max-w-md space-y-5">
            {info.name !== null && (
              <div className="space-y-2">
                <Label htmlFor="join-name">What should we call you?</Label>
                <input id="join-name" name="name" className="field" defaultValue={info.name} required maxLength={40} autoComplete="name" />
                <p className="text-sm text-muted-foreground">Your friends see this name. You can change it later.</p>
              </div>
            )}
            <p className="text-lg">
              This link signs you in on this browser and works once. Open it in the browser you normally use.
            </p>
            <FormError>{error}</FormError>
            <Button size="lg" disabled={busy}>Sign in</Button>
          </form>
        )}
      </Page>
    </>
  );
}
