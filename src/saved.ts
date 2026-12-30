import { anyPrice, categories, type Offer, type Watch } from './types';
import { colorway } from './colorway';
import type { groupOffers } from './offer-groups';
import { shoeIdentity } from './shoe-identity';
import { widths, type Width } from './us-sizes';
// What the private data repository holds. The page edits watches.json and
// settings.json; each check writes catalogue.json.
export type Group = ReturnType<typeof groupOffers>[number];
export interface SavedWatch extends Pick<Watch, 'id' | 'kind' | 'query' | 'category' | 'fit' | 'size' | 'budget' | 'min_discount' | 'active' | 'created_at'> {
  width: string;
}
export interface Settings {
  filters?: Record<string, string>;
}
export interface Source {
  id: string; name: string; url: string; adapter: string; status: string; last_success: string | null; last_attempt: string | null;
  product_count: number; error: string | null; label: string;
}
export interface Results {
  // Watches added after this were not looked up yet.
  startedAt?: string;
  checkedAt: string;
  offers: Group[];
  sources: Source[];
}
export const maxWatches = 25;
export function watchProblem(w: SavedWatch): string | null {
  const size = Number(w.size);
  if (!/^[\w-]{1,64}$/.test(w.id) || !['category', 'brand', 'model'].includes(w.kind) || !['men', 'women', 'kids', 'any'].includes(w.fit)) return 'Choose a shoe and a gender.';
  if (!(categories as readonly string[]).includes(w.category)) return 'Choose a type of shoe.';
  if (typeof w.query !== 'string' || w.query.length > 100 || (w.kind !== 'category' && !w.query.trim())) return 'Enter the shoe’s name.';
  if (!/^\d{1,2}(\.5)?$/.test(w.size) || size < (w.fit === 'kids' ? 0.5 : 2) || size > (w.fit === 'kids' ? 13.5 : 18)) return 'Choose a size.';
  if (w.width && !widths.includes(w.width as Width)) return 'Choose a width.';
  if (!Number.isInteger(w.budget) || w.budget < 1500 || (w.budget > 50000 && w.budget !== anyPrice)) return 'Enter a maximum price from $15 to $500.';
  if (!Number.isInteger(w.min_discount) || w.min_discount < 0 || w.min_discount > 90) return 'Enter a discount from 0 to 90%.';
  if (w.budget === anyPrice && !w.min_discount) return 'Set a maximum price, a minimum discount, or both.';
  return null;
}
export const asWatch = (w: SavedWatch): Watch => ({ ...w, active: w.active ? 1 : 0, owner_id: 'local', email: 'me', size_system: 'US', colour: '', consent_at: w.created_at });
// Most stores' links differ only in a variant number per size; only that is saved.
export function pack<T extends { url: string; sizeUrls?: Record<string, string> }>(g: T): T {
  const shared = g.url.replace(/variant=\d+$/, 'variant=');
  const sizeUrls = Object.fromEntries(Object.entries(g.sizeUrls ?? {}).map(([size, url]) => [size, shared !== g.url && url.startsWith(shared) && /^\d+$/.test(url.slice(shared.length)) ? url.slice(shared.length) : url]));
  return { ...g, sizeUrls };
}
export function urlFor(g: { url: string; sizeUrls?: Record<string, string> }, size: string): string {
  const own = g.sizeUrls?.[size] ?? g.url;
  return /^\d+$/.test(own) ? g.url.replace(/variant=\d+$/, `variant=${own}`) : own;
}
// The first two of each shoe's colorway, so pass the cheapest first. Without a
// color name there is no telling whether two listings are the same colorway.
export function twoPerColorway<T>(list: T[], offer: (item: T) => Offer): T[] {
  const seen = new Map<string, number>();
  return list.filter((item) => {
    const o = offer(item), color = colorway(o.colour).toLowerCase(), key = `${shoeIdentity(o).key}|${color || `${o.source_id}:${o.product_id}`}`, count = (seen.get(key) ?? 0) + 1;
    seen.set(key, count);
    return count <= 2;
  });
}
// "Skyward X -2" skips version 2, but is still called Skyward X.
export const watchTitle = (query: string) => query.replace(/(^|\s)-\S+/g, ' ').replace(/\s+/g, ' ').trim() || query;
// One entry per size again, for matching.
export const inSize = (groups: Group[], size: string): Offer[] =>
  groups.filter((g) => g.sizes.includes(size)).map((g) => ({ ...g, size, url: urlFor(g, size) }));
