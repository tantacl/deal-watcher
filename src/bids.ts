// StockX bids, entered by hand: StockX's official interface can't show or place
// them. It does tell the highest bid for a size, which is enough to notice
// being outbid. Used by both the page and the check.
export interface SavedBid {
  id: string;
  slug: string;
  fit: string;
  size: string;
  // In cents, like every other price here.
  amount: number;
  changed_at: string;
}
export interface BidStatus {
  // Which shoe and size this belongs to; an edited bid is looked up again.
  of: string;
  title?: string;
  product?: string;
  variant?: string;
  high?: number | null;
  at?: string;
  problem?: string;
  // The last alert, so the same high bid is only reported once.
  told?: { high: number; amount: number };
}
export interface BidResults {
  checkedAt: string;
  // Checks in a row that got nowhere, and why.
  failures: number;
  error?: string;
  bids: Record<string, BidStatus>;
}
export const maxBids = 25;
export const bidKey = (b: SavedBid) => `${b.slug}|${b.fit}|${b.size}`;
export const nextBid = (high: number) => (Math.floor(high / 100) + 1) * 100;
export const bidUrl = (b: SavedBid) => `https://stockx.com/${b.slug}?size=${encodeURIComponent(b.size)}`;
export const slugTitle = (slug: string) => slug.split('-').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
// Finds the shoe in whatever was pasted, also inside a shared message or on one
// of StockX's country pages.
export function stockxLink(text: string): { slug: string; size?: string } | null {
  const url = URL.parse(text.match(/https?:\/\/\S+/i)?.[0] ?? `https://${text.trim()}`);
  if (!url || !/^(www\.)?stockx\.com$/i.test(url.hostname)) return null;
  const parts = url.pathname.toLowerCase().split('/').filter((p) => p && p !== 'buy' && !/^[a-z]{2}(-[a-z]{2,4})?$/.test(p));
  if (parts.length !== 1 || !/^[a-z0-9]+(-[a-z0-9]+)+$/.test(parts[0]) || parts[0].length > 120) return null;
  const size = url.searchParams.get('size') ?? '';
  return { slug: parts[0], ...(/^\d{1,2}(\.5)?$/.test(size) ? { size } : {}) };
}
export function bidProblem(b: SavedBid): string | null {
  if (!/^[\w-]{1,64}$/.test(b.id) || typeof b.slug !== 'string' || !/^[a-z0-9]+(-[a-z0-9]+)+$/.test(b.slug) || b.slug.length > 120) return 'Paste the shoe’s link from stockx.com.';
  if (!['men', 'women'].includes(b.fit)) return 'Choose a gender.';
  if (!/^\d{1,2}(\.5)?$/.test(b.size) || Number(b.size) < 2 || Number(b.size) > 18) return 'Choose a size.';
  if (!Number.isInteger(b.amount) || b.amount % 100 || b.amount < 100 || b.amount > 1000000) return 'Enter your bid in whole dollars, up to $10,000.';
  return null;
}
// waiting: not checked since it was added or changed. lower: StockX's highest
// bid is below this one, so this bid ended or doesn't show yet.
export type BidState = 'waiting' | 'problem' | 'outbid' | 'top' | 'lower';
export function bidState(b: SavedBid, s?: BidStatus): BidState {
  if (!s || s.of !== bidKey(b) || !s.at || s.at < b.changed_at) return 'waiting';
  if (s.problem) return 'problem';
  return (s.high ?? 0) > b.amount ? 'outbid' : s.high === b.amount ? 'top' : 'lower';
}
