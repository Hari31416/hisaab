import type { Category, GroupIcon } from "./categories";
import type { Share, SplitType, Transfer } from "./money";

export type Me = { id: string; name: string; isAdmin: boolean };
export type Person = { id: string; name: string; isAdmin: boolean; joined: boolean };
export type GroupSummary = { id: string; name: string; icon: GroupIcon; memberIds: string[]; net: number };
export type RecentEntry = {
  id: string;
  groupId: string;
  /** Description and category are null for a payment between two people. */
  description: string | null;
  category: Category | null;
  amount: number;
  on: string;
  from: string;
  to: string | null;
  /** What this entry did to the viewer's own balance. */
  mine: number;
};
export type HomeData = {
  groups: GroupSummary[];
  /** Suggested payments the viewer is part of. */
  transfers: (Transfer & { groupId: string })[];
  recent: RecentEntry[];
  names: Record<string, string>;
};
export type Expense = {
  id: string;
  description: string;
  amount: number;
  paidBy: string;
  splitType: SplitType;
  category: Category;
  spentOn: string;
  createdAt: string;
  shares: Share[];
};
export type Settlement = {
  id: string;
  from: string;
  to: string;
  amount: number;
  paidOn: string;
  createdAt: string;
};
export type GroupDetail = {
  id: string;
  name: string;
  icon: GroupIcon;
  members: { id: string; name: string; net: number }[];
  transfers: Transfer[];
  expenses: Expense[];
  settlements: Settlement[];
  /** Totals for the whole group, largest first. */
  spending: { category: Category; amount: number }[];
  /** True when older entries were left out. Balances always count everything. */
  truncated: boolean;
};
/** The name the admin typed, to confirm on a first join. Null when the person has joined before. */
export type JoinInfo = { name: string | null };
export type SignInLink = { token: string; expiresAt: string };
