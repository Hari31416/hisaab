export const CATEGORIES = [
  "food", "groceries", "transport", "stay", "home", "bills", "fun", "shopping", "health", "other",
] as const;
export type Category = (typeof CATEGORIES)[number];

// Checked in order, so "hotel dinner" is food and "electricity bill" is bills.
const KEYWORDS: [Category, string][] = [
  ["groceries", "grocery|groceries|vegetables?|sabzi|fruits?|milk|kirana|blinkit|zepto|instamart|bigbasket|dmart|supermarket"],
  ["food", "food|breakfast|lunch|dinner|brunch|snacks?|tea|chai|coffee|cafe|restaurant|pizza|biryani|swiggy|zomato|drinks?|beers?|bar|thali|dessert|ice cream"],
  ["transport", "cab|taxi|uber|ola|rapido|auto|bus|train|irctc|metro|flights?|petrol|diesel|fuel|toll|parking|scooters?|bikes?|car|ferry"],
  ["stay", "hotel|hostel|villa|airbnb|resort|homestay|room|oyo|stay"],
  ["bills", "bills?|electricity|wifi|internet|broadband|recharge|gas|water|dth|subscription|netflix|spotify"],
  ["home", "rent|maid|cook|cleaning|furniture|repairs?|plumber|electrician|deposit|maintenance"],
  ["fun", "movies?|cinema|concert|party|games?|bowling|trek|tickets?|entry|museum|club|scuba"],
  ["health", "medicines?|doctor|pharmacy|hospital|clinic|gym|apollo"],
  ["shopping", "shopping|clothes|shoes|gifts?|amazon|flipkart|myntra|souvenirs?"],
];
const RULES = KEYWORDS.map(([category, words]) => [category, new RegExp(`\\b(?:${words})\\b`, "i")] as const);

const match = (text: string): Category | undefined => RULES.find(([, pattern]) => pattern.test(text))?.[0];

/** The words before "with", "at" and so on say what it was: "Villa with breakfast" is a stay. */
export function guessCategory(description: string): Category {
  const subject = description.split(/\s(?:with|at|in|for|from|near|to)\s/i)[0]!;
  return match(subject) ?? match(description) ?? "other";
}

export const GROUP_ICONS = ["friends", "trip", "home", "food", "party", "couple", "work", "sport"] as const;
export type GroupIcon = (typeof GROUP_ICONS)[number];

const GROUP_RULES: [GroupIcon, RegExp][] = [
  ["trip", /\b(?:trip|travel|tour|vacation|holiday|weekend|trek|goa|manali|kerala|ladakh|roadtrip)\b/i],
  ["home", /\b(?:flat|flatmates?|home|house|room|roommates?|rent|pg|apartment)\b/i],
  ["party", /\b(?:party|birthday|wedding|diwali|holi|new year|shaadi)\b/i],
  ["food", /\b(?:food|lunch|dinner|mess|tiffin|snacks|chai)\b/i],
  ["work", /\b(?:work|office|team|colleagues)\b/i],
  ["sport", /\b(?:cricket|football|badminton|gym|sports?|turf)\b/i],
];

export function guessGroupIcon(name: string): GroupIcon {
  return GROUP_RULES.find(([, pattern]) => pattern.test(name))?.[0] ?? "friends";
}
