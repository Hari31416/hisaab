import {
  BedDouble, Car, HandCoins, HeartPulse, House, ReceiptText, ShoppingBag, ShoppingBasket, Ticket, Utensils, Zap,
} from "lucide-react";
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

export function Spending({ spending }: { spending: { category: Category; amount: number }[] }) {
  const total = spending.reduce((sum, s) => sum + s.amount, 0);
  return (
    <ul className="border-t">
      {spending.map(({ category, amount }) => {
        const { label, Icon } = CATEGORY_INFO[category];
        return (
          <li key={category} className="grid min-h-12 grid-cols-[1.5rem_5.5rem_minmax(0,1fr)_auto] items-center gap-3 border-b">
            <Icon aria-hidden="true" className="size-5" strokeWidth={1.75} />
            <span>{label}</span>
            <span aria-hidden="true"><span className="block h-2 rounded-r-sm bg-foreground/70" style={{ width: `${Math.max(1, (amount / total) * 100)}%` }} /></span>
            <span className="font-semibold">{formatPaise(amount)}</span>
          </li>
        );
      })}
    </ul>
  );
}
