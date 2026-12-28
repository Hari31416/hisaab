import type { FormEvent } from "react";
import { useState } from "react";
import { Briefcase, Dumbbell, Heart, House, PartyPopper, Plane, Users, Utensils } from "lucide-react";
import { GROUP_ICONS, guessGroupIcon } from "@shared/categories";
import type { GroupIcon } from "@shared/categories";
import type { Me, Person } from "@shared/api";
import { api, navigate, useApi, useSubmit } from "@/lib/client";
import { FormError, IconPicker, LoadState } from "@/components/common";
import type { IconInfo } from "@/components/common";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";

const GROUP_ICON_INFO: Record<GroupIcon, IconInfo> = {
  friends: { label: "Friends", Icon: Users },
  trip: { label: "Trip", Icon: Plane },
  home: { label: "Home", Icon: House },
  food: { label: "Food", Icon: Utensils },
  party: { label: "Party", Icon: PartyPopper },
  couple: { label: "Couple", Icon: Heart },
  work: { label: "Work", Icon: Briefcase },
  sport: { label: "Sport", Icon: Dumbbell },
};

export function GroupBadge({ icon, className = "size-11 bg-cloth !text-white" }: { icon: GroupIcon; className?: string }) {
  const { Icon } = GROUP_ICON_INFO[icon];
  return (
    <span className={`grid shrink-0 place-items-center rounded-md ${className}`}>
      <Icon aria-hidden="true" className="size-6" strokeWidth={1.75} />
    </span>
  );
}

/** Creates a group, or edits the name and icon of an existing one. */
export function GroupForm({ me, group, onSaved }: {
  me: Me;
  group?: { id: string; name: string; icon: GroupIcon };
  onSaved?: () => Promise<void>;
}) {
  const [name, setName] = useState(group?.name ?? "");
  // Follows the name until someone picks one by hand.
  const [picked, setPicked] = useState<GroupIcon | undefined>(group?.icon);
  const icon = picked ?? guessGroupIcon(name);
  const { busy, error, submit } = useSubmit();
  function save(e: FormEvent<HTMLFormElement>): void {
    e.preventDefault();
    const memberIds = new FormData(e.currentTarget).getAll("member");
    void submit(async () => {
      if (group) {
        await api("PUT", `/groups/${group.id}`, { name, icon });
        await onSaved?.();
      } else {
        const { id } = await api<{ id: string }>("POST", "/groups", { name, icon, memberIds });
        navigate(`/g/${id}`);
      }
    });
  }
  return (
    <form onSubmit={save} className="space-y-5">
      <div className="space-y-2">
        <Label htmlFor="group-name">Name</Label>
        <input id="group-name" className="field" required maxLength={40} placeholder="Goa trip" autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} />
      </div>
      <IconPicker legend="Icon" name="icon" ids={GROUP_ICONS} info={GROUP_ICON_INFO} value={icon} onChange={setPicked} className="grid-cols-4" />
      {!group && <MemberChoices me={me} />}
      <FormError>{error}</FormError>
      <Button size="lg" className="w-full" disabled={busy}>{group ? "Save changes" : "Create group"}</Button>
    </form>
  );
}

function MemberChoices({ me }: { me: Me }) {
  const people = useApi<Person[]>("/users");
  const others = people.data?.filter((p) => p.id !== me.id);
  return (
    <fieldset>
      <legend className="pb-1 text-sm font-medium">Who's in it, besides you</legend>
      {!others ? <LoadState error={people.error} retry={people.reload} /> : others.length === 0 ? (
        <p className="text-muted-foreground">Nobody has been invited yet. You can add people later.</p>
      ) : others.map((p) => (
        <label key={p.id} className="flex min-h-11 items-center gap-3 border-b">
          <input type="checkbox" name="member" value={p.id} className="size-5 accent-[var(--ink)]" /> {p.name}
        </label>
      ))}
    </fieldset>
  );
}
