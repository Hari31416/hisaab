import {
  BedDouble, Car, HandCoins, HeartPulse, House, ReceiptText, ShoppingBag, ShoppingBasket, Ticket, Utensils, Zap,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { Category } from "@shared/categories";
import { formatPaise } from "@shared/money";
import { shortDate } from "@/components/common";
import type { IconInfo } from "@/components/common";

export const CATEGORY_INFO: Record<Category, IconInfo> = {
  food: { label: "Food", Icon: Utensils },
  groceries: { label: "Groceries", Icon: ShoppingBasket },
  transport: { label: "Transport", Icon: Car },
  stay: { label: "Stay", Icon: BedDouble },
  home: { label: "Home", Icon: House },
  bills: { label: "Bills", Icon: Zap },
  fun: { label: "Fun", Icon: Ticket },
  shopping: { label: "Shopping", Icon: ShoppingBag },
  health: { label: "Health", Icon: HeartPulse },
  other: { label: "Other", Icon: ReceiptText },
};

/** What goes in the ledger margin: an icon with the date under it. No category means a payment. */
export function EntryMargin({ category, on }: { category: Category | null; on: string }) {
  const { label, Icon } = category ? CATEGORY_INFO[category] : { label: "Payment", Icon: HandCoins };
  return (
    <span className="flex flex-col items-center gap-1.5 pr-2 text-center">
      <Icon role="img" aria-label={label} className={`size-6 ${category ? "text-foreground" : "text-credit"}`} strokeWidth={1.75} />
      <span>{shortDate(on)}</span>
    </span>
  );
}

export type Bar = { key: string; label: string; amount: number; Icon?: LucideIcon; detail?: string };

export function BarList({ bars }: { bars: Bar[] }) {
  const max = Math.max(1, ...bars.map((b) => b.amount));
  return (
    <ul className="border-t">
      {bars.map(({ key, label, amount, Icon, detail }) => (
        <li key={key} className="flex min-h-14 items-center gap-3 border-b py-2">
          {Icon && <Icon aria-hidden="true" className="size-5 shrink-0" strokeWidth={1.75} />}
          <span className="min-w-0 grow">
            <span className="flex items-baseline justify-between gap-3">
              <span className="min-w-0 truncate">{label}{detail && <span className="text-sm text-muted-foreground"> {detail}</span>}</span>
              <span className="font-semibold">{formatPaise(amount)}</span>
            </span>
            <span aria-hidden="true" className="mt-1 block h-2 rounded-r-sm bg-foreground" style={{ width: `${(amount / max) * 100}%`, minWidth: amount ? 2 : 0 }} />
          </span>
        </li>
      ))}
    </ul>
  );
}
