export type SplitType = "equal" | "exact" | "percent" | "shares";
export type SplitInput = { userId: string; value: number };
export type Share = { userId: string; amount: number; input: number };
export type Transfer = { from: string; to: string; amount: number };

/** 1 crore rupees in paise. Keeps every intermediate product a safe integer. */
export const MAX_AMOUNT = 1_000_000_000;

/** 1,000 shares, in hundredths, so that 1.5 shares works. Also bounds total * weight. */
const MAX_SHARES = 100_000;

export class SplitError extends Error {}

export function formatPaise(paise: number): string {
  return (paise / 100).toLocaleString("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: paise % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  });
}

/** Parses "1,234.5" to 123450 without floating point. Also reads percents and shares as hundredths. */
export function parseDecimal(text: string): number | null {
  const match = /^(\d{1,9})?(?:\.(\d{0,2}))?$/.exec(text.replace(/[,\s]/g, ""));
  if (!match || (!match[1] && !match[2])) return null;
  return Number(match[1] ?? 0) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
}

/** The reverse of parseDecimal, for filling inputs: 3016480 gives "30164.80". */
export function toDecimal(value: number): string {
  return value % 100 === 0 ? String(value / 100) : (value / 100).toFixed(2);
}

/**
 * Splits a total so that shares always add up to it exactly.
 * Leftover paise go to the largest fractional remainders, then in list order.
 */
export function splitAmount(total: number, type: SplitType, inputs: SplitInput[]): Share[] {
  if (inputs.length === 0) throw new SplitError("Pick at least one person to split with");
  if (new Set(inputs.map((i) => i.userId)).size !== inputs.length)
    throw new SplitError("Each person can only appear once in a split");

  if (type === "exact") {
    const sum = inputs.reduce((s, i) => s + i.value, 0);
    if (sum !== total)
      throw new SplitError(`Shares add up to ${formatPaise(sum)}, not ${formatPaise(total)}`);
    return inputs.map((i) => ({ userId: i.userId, amount: i.value, input: i.value }));
  }

  const weights = inputs.map((i) => (type === "equal" ? 1 : i.value));
  const weightSum = weights.reduce((s, w) => s + w, 0);
  if (type === "percent" && weightSum !== 10_000)
    throw new SplitError(`Percentages add up to ${weightSum / 100}%, not 100%`);

  if (type === "shares") {
    if (weightSum === 0) throw new SplitError("Give at least one person a share");
    if (weights.some((w) => w > MAX_SHARES)) throw new SplitError("Use at most 1,000 shares per person");
  }

  const shares = inputs.map((i, index) => {
    const product = total * weights[index]!;
    return {
      userId: i.userId,
      amount: Math.floor(product / weightSum),
      input: type === "equal" ? 0 : i.value,
      remainder: product % weightSum,
    };
  });
  const leftover = total - shares.reduce((s, x) => s + x.amount, 0);
  [...shares]
    .sort((a, b) => b.remainder - a.remainder)
    .slice(0, leftover)
    .forEach((s) => s.amount++);
  return shares.map(({ remainder: _, ...share }) => share);
}

/**
 * Turns net balances into at most n-1 payments by matching the biggest debtor
 * with the biggest creditor. Positive net means the group owes that person.
 */
export function simplifyDebts(balances: { userId: string; net: number }[]): Transfer[] {
  const open = balances.filter((b) => b.net !== 0).map((b) => ({ ...b }));
  const transfers: Transfer[] = [];
  while (open.length > 1) {
    open.sort((a, b) => a.net - b.net || a.userId.localeCompare(b.userId));
    const debtor = open[0]!;
    const creditor = open[open.length - 1]!;
    const amount = Math.min(-debtor.net, creditor.net);
    if (amount <= 0) throw new Error("Balances do not sum to zero");
    transfers.push({ from: debtor.userId, to: creditor.userId, amount });
    debtor.net += amount;
    creditor.net -= amount;
    for (let i = open.length - 1; i >= 0; i--) if (open[i]!.net === 0) open.splice(i, 1);
  }
  return transfers;
}
