import { shoeType } from './shoe-type';
import { StoreUnavailableError } from './sources';
import type { Env, Offer, Watch } from './types';
import { usSize, usWidth, widthInTitle } from './us-sizes';

// eBay and StockX, read only through their official interfaces with the user's
// own keys. Their websites are never opened by this app.
export const marketplaceIds = ['ebay', 'stockx'] as const;
export const marketplaceReady = (env: Env, id: string) => (id === 'ebay' ? !!env.EBAY : id === 'stockx' ? !!env.STOCKX : true);

const plain = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9.+]+/g, ' ').trim();
const literal = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// "Hoka Skyward X -2" becomes the name to search for and the words to refuse.
export function model(query: string) {
  const without = [...query.matchAll(/(?:^|\s)-(\S+)/g)].map((m) => plain(m[1])),
    name = query.replace(/(^|\s)-\S+/g, ' ').replace(/\s+/g, ' ').trim();
  return { name, without };
}
const brands = /^(asics|hoka(?: one one)?|nike|brooks|saucony|new balance|adidas|puma|on|altra|mizuno|salomon|topo(?: athletic)?|craft|diadora|under armour)\s+/;
// Sellers write long titles, so the model name must appear in one piece:
// "Superblast 3 ... lot of 2" is not a Superblast 2.
export function namesModel(title: string, name: string, without: string[] = []) {
  const full = plain(name),
    brand = full.match(brands)?.[1],
    words = (brand ? full.slice(brand.length).trim() : full).split(' ').filter(Boolean);
  if (!words.length) return false;
  const text = plain(title),
    phrase = `(?<![a-z0-9])${words.map(literal).join(' ?')}`;
  if (brand && !text.includes(brand.split(' ')[0])) return false;
  if (!new RegExp(`${phrase}(?![a-z0-9+]|\\.\\d)`).test(text)) return false;
  return !without.some((w) => new RegExp(`${phrase} ?${literal(w)}(?![a-z0-9])`).test(text));
}
const dollars = (value: unknown) => {
  const n = Math.round(Number(value) * 100);
  return value !== null && value !== undefined && value !== '' && n > 0 && n <= 150000 ? n : null;
};
const brandOf = (value: unknown, name: string) => String(value || name.split(' ')[0]).replace(/^hoka one one$/i, 'Hoka').toUpperCase();
const titled = (name: string, fit: string) => `${name} ${fit === 'women' ? 'Women’s' : 'Men’s'} Shoes`;
export const usableWatches = (watches: Watch[]) =>
  watches.filter((w) => w.active && w.kind === 'model' && w.size_system === 'US' && w.size && w.fit !== 'kids' && model(w.query).name);

async function request(name: string, url: string, init: RequestInit) {
  let response: Response;
  try {
    response = await fetch(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(20000) });
  } catch {
    throw new StoreUnavailableError(`${name} could not be reached`);
  }
  if (response.ok) return (await response.json()) as any;
  await response.body?.cancel();
  if (response.status === 429) throw new StoreUnavailableError(`${name} paused: HTTP 429; retry after 12 hours`);
  if ([400, 401, 403].includes(response.status) && /oauth/.test(url)) throw new StoreUnavailableError(`${name} did not accept the saved sign-in. Connect ${name} again.`);
  if (response.status === 404) return null;
  throw new StoreUnavailableError(`${name} answered with HTTP ${response.status}`);
}
const tokens = new Map<string, { value: string; until: number }>();
export const forgetTokens = () => tokens.clear();
async function token(key: string, name: string, url: string, init: RequestInit) {
  const known = tokens.get(key);
  if (known && known.until > Date.now()) return known.value;
  const reply = await request(name, url, { method: 'POST', ...init });
  if (typeof reply?.access_token !== 'string') throw new StoreUnavailableError(`${name} did not accept the saved sign-in. Connect ${name} again.`);
  tokens.set(key, { value: reply.access_token, until: Date.now() + Math.max(60, Number(reply.expires_in ?? 3600) - 300) * 1000 });
  return reply.access_token as string;
}

// ---------------------------------------------------------------- eBay
const ebayApi = 'https://api.ebay.com';
export async function ebayToken(account: NonNullable<Env['EBAY']>) {
  return token(`ebay:${account.id}`, 'eBay', `${ebayApi}/identity/v1/oauth2/token`, {
    headers: { Authorization: `Basic ${btoa(`${account.id}:${account.secret}`)}`, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'client_credentials', scope: `${ebayApi}/oauth/api_scope` }).toString(),
  });
}
async function ebay(env: Env, path: string, query: Record<string, string> = {}) {
  const url = new URL(`/buy/browse/v1/${path}`, ebayApi);
  for (const [k, v] of Object.entries(query)) url.searchParams.set(k, v);
  return request('eBay', url.href, { headers: { Authorization: `Bearer ${await ebayToken(env.EBAY!)}`, 'X-EBAY-C-MARKETPLACE-ID': 'EBAY_US' } });
}
// Any US ZIP turns on the Authenticity Guarantee filter; this one is not the user's.
const anywhere = { deliveryCountry: 'US', deliveryPostalCode: '10001' };
const mensAthleticShoes = '15709';
interface EbayItem {
  itemId: string;
  title: string;
  price?: { value: string; currency: string };
  conditionId?: string;
  buyingOptions?: string[];
  qualifiedPrograms?: string[];
  authenticityGuarantee?: object;
  itemEndDate?: string;
  itemWebUrl: string;
  brand?: string;
  color?: string;
  image?: { imageUrl?: string };
  localizedAspects?: { name: string; value: string }[];
  estimatedAvailabilities?: { estimatedAvailabilityStatus?: string }[];
  itemGroupHref?: string;
  itemGroupType?: string;
}
const aspect = (item: EbayItem, name: RegExp) => item.localizedAspects?.find((a) => name.test(a.name))?.value?.trim() ?? '';
// Every rule is confirmed on the listing itself, not just asked of the search:
// brand new, Buy It Now, Authenticity Guarantee, the right shoe and a US size.
export function ebayOffer(item: EbayItem, name: string, without: string[], now: string): Offer | null {
  const department = aspect(item, /^department$/i),
    women = /women/i.test(department) && !/unisex|(?<!wo)men/i.test(department),
    fit = women ? 'women' : 'men',
    size = usSize(aspect(item, /^us shoe size/i).replace(/^(?:men’?'?s|women’?'?s)\s*/i, '')),
    width = usWidth(aspect(item, /^(?:us )?shoe width$/i).replace(/\s*\(.*$/, ''), fit),
    price = item.price?.currency === 'USD' ? dollars(item.price.value) : null,
    sized = size?.plain ?? (women ? size?.women : size?.men),
    guaranteed = item.qualifiedPrograms?.includes('AUTHENTICITY_GUARANTEE') || !!item.authenticityGuarantee;
  if (item.conditionId !== '1000' || !item.buyingOptions?.includes('FIXED_PRICE') || !guaranteed) return null;
  if (!sized || !width || price === null || /\b(kids|boys|girls|youth|toddler)\b/i.test(department)) return null;
  if (!namesModel(item.title, name, without) || !item.itemWebUrl.startsWith('https://www.ebay.com/itm/')) return null;
  const stock = item.estimatedAvailabilities ?? [],
    ended = !!item.itemEndDate && item.itemEndDate <= now;
  return {
    id: `ebay:${item.itemId}`,
    source_id: 'ebay',
    product_id: item.itemId,
    title: titled(name, fit),
    brand: brandOf(item.brand || aspect(item, /^brand$/i), name),
    category: shoeType(name, brandOf(item.brand || aspect(item, /^brand$/i), name), 'ebay'),
    fit,
    size_system: 'US',
    size: sized,
    width,
    colour: (item.color || aspect(item, /^colou?r$/i)).slice(0, 80),
    price,
    // Sellers choose their own "was" price, so it is not used for % off.
    reference_price: null,
    currency: 'USD',
    image: item.image?.imageUrl ?? '',
    url: item.itemWebUrl,
    available: !ended && !(stock.length && stock.every((s) => s.estimatedAvailabilityStatus === 'OUT_OF_STOCK')) ? 1 : 0,
    checked_at: now,
  };
}
const itemsPerWatch = 200;
async function collectEbay(env: Env, watches: Watch[], now: string) {
  const offers = new Map<string, Offer>(),
    details = new Map<string, Promise<EbayItem | null>>();
  let skipped = 0;
  for (const watch of watches) {
    const { name, without } = model(watch.query),
      men = watch.fit !== 'women';
    const found = new Map<string, EbayItem>();
    for (let offset = 0; offset < 1000; offset += 200) {
      const page = await ebay(env, 'item_summary/search', {
        q: name,
        // Without a category eBay still returns only Buy It Now listings by default.
        ...(men ? { category_ids: mensAthleticShoes } : {}),
        filter: [
          ...(men ? ['buyingOptions:{FIXED_PRICE}'] : []),
          'conditionIds:{1000}',
          'qualifiedPrograms:{AUTHENTICITY_GUARANTEE}',
          `deliveryCountry:${anywhere.deliveryCountry}`,
          `deliveryPostalCode:${anywhere.deliveryPostalCode}`,
          `price:[..${(watch.budget / 100).toFixed(2)}]`,
          'priceCurrency:USD',
        ].join(','),
        sort: 'price',
        limit: '200',
        offset: String(offset),
      });
      const items = (page?.itemSummaries ?? []) as EbayItem[];
      for (const item of items) if (item?.itemId && namesModel(item.title ?? '', name, without)) found.set(item.itemId, item);
      if (items.length < 200) break;
    }
    // One listing can hold many sizes and colors, each with its own number.
    const ids = new Set<string>();
    for (const item of found.values()) {
      const group = item.itemGroupHref && new URL(item.itemGroupHref).searchParams.get('item_group_id');
      if (!group) ids.add(item.itemId);
      else
        for (const each of ((await ebay(env, 'item/get_items_by_item_group', { item_group_id: group }))?.items ?? []) as EbayItem[]) {
          const size = usSize(aspect(each, /^us shoe size/i).replace(/^(?:men’?'?s|women’?'?s)\s*/i, ''));
          if (size && [size.plain, size.men, size.women].includes(watch.size) && (dollars(each.price?.value) ?? Infinity) <= watch.budget) ids.add(each.itemId);
        }
    }
    const queue = [...ids];
    skipped += Math.max(0, queue.length - itemsPerWatch);
    queue.splice(itemsPerWatch);
    await Promise.all(
      Array.from({ length: 4 }, async () => {
        for (let id = queue.shift(); id; id = queue.shift()) {
          if (!details.has(id)) details.set(id, ebay(env, `item/${encodeURIComponent(id)}`));
          const item = await details.get(id)!,
            offer = item && ebayOffer(item, name, without, now);
          if (offer) offers.set(offer.id, offer);
        }
      }),
    );
  }
  return { offers: [...offers.values()], skipped };
}

// -------------------------------------------------------------- StockX
const stockxApi = 'https://api.stockx.com/v2';
export async function stockxToken(account: NonNullable<Env['STOCKX']>) {
  return token(`stockx:${account.id}:${account.refresh}`, 'StockX', 'https://accounts.stockx.com/oauth/token', {
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      client_id: account.id,
      client_secret: account.secret,
      audience: 'gateway.stockx.com',
      refresh_token: account.refresh,
    }).toString(),
  });
}
let nextStockx = 0;
export async function stockx(env: Env, path: string) {
  const authorization = `Bearer ${await stockxToken(env.STOCKX!)}`;
  // StockX allows one request a second.
  const at = Math.max(Date.now(), nextStockx);
  nextStockx = at + (env.STOCKX_GAP ?? 1050);
  await Bun.sleep(at - Date.now());
  return request('StockX', `${stockxApi}${path}`, { headers: { Authorization: authorization, 'x-api-key': env.STOCKX!.key } });
}
interface StockxProduct {
  productId: string;
  urlKey: string;
  title: string | null;
  brand: string | null;
  productAttributes?: { gender?: string | null; colorway?: string | null; color?: string | null };
}
interface StockxVariant {
  variantId: string;
  sizeChart?: { defaultConversion?: Conversion | null; availableConversions?: Conversion[] };
}
interface Conversion {
  size: string | null;
  type: string | null;
}
export function stockxVariantFor(variants: StockxVariant[], size: string, fit: string) {
  const chart = fit === 'women' ? 'us w' : 'us m';
  return variants.find((v) =>
    [v.sizeChart?.defaultConversion, ...(v.sizeChart?.availableConversions ?? [])].some(
      (c) => c?.type?.toLowerCase() === chart && String(c.size ?? '').replace(/^US\s*[MW]?\s*/i, '').replace(/[MW]$/i, '').trim() === size,
    ),
  );
}
// Pairs that pass through StockX's own verification: its standard and Flex
// markets. Shoes shipped straight from a seller ("Direct") are left out.
export function stockxPrice(data: any) {
  const standard = data?.standardMarketData ? data.standardMarketData.lowestAsk : data?.lowestAskAmount,
    flex = data?.flexMarketData ? data.flexMarketData.lowestAsk : data?.flexLowestAskAmount,
    asks = [standard, flex].map(dollars).filter((n): n is number => n !== null);
  return data?.currencyCode === 'USD' && asks.length ? Math.min(...asks) : null;
}
const id = /^[\w-]{1,80}$/;
async function collectStockx(env: Env, watches: Watch[], now: string) {
  const offers = new Map<string, Offer>(),
    deadline = Date.now() + 140000;
  let skipped = 0;
  for (const watch of watches) {
    const { name, without } = model(watch.query),
      fit = watch.fit === 'women' ? 'women' : 'men',
      products = new Map<string, StockxProduct>();
    // Every colorway is its own product, so read all pages of results.
    for (let page = 1; page <= 6; page++) {
      const reply = await stockx(env, `/catalog/search?${new URLSearchParams({ query: name, pageNumber: String(page), pageSize: '50' })}`),
        found = ((reply?.products ?? []) as StockxProduct[]).filter((p) => {
          const gender = p.productAttributes?.gender?.toLowerCase() ?? '';
          return (
            id.test(p.productId) && /^[\w-]+$/.test(p.urlKey) && namesModel(`${p.brand ?? ''} ${p.title ?? ''}`, name, without) &&
            !/kid|child|preschool|toddler|infant|youth/.test(gender) && (fit === 'women' || !/^women/.test(gender)) && (fit === 'men' || !/^men/.test(gender))
          );
        });
      for (const p of found) products.set(p.productId, p);
      if (!reply?.hasNextPage || !found.length) break;
    }
    for (const p of products.values()) {
      const width = widthInTitle(p.title ?? '', fit);
      if (watch.width && width !== watch.width) continue;
      if (Date.now() > deadline) {
        skipped++;
        continue;
      }
      // The size's number never changes, so it is looked up only once.
      const key = `stockx-size:${p.productId}:${fit}:${watch.size}`;
      let variant = (await env.DB.prepare('SELECT value FROM app_state WHERE key=?').bind(key).first<{ value: string }>())?.value;
      if (!variant) {
        variant = stockxVariantFor((await stockx(env, `/catalog/products/${p.productId}/variants`)) ?? [], watch.size, fit)?.variantId;
        if (!variant || !id.test(variant)) continue;
        await env.DB.prepare('INSERT INTO app_state(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').bind(key, variant).run();
      }
      const price = stockxPrice(await stockx(env, `/catalog/products/${p.productId}/variants/${variant}/market-data?currencyCode=USD`));
      if (price === null) continue;
      offers.set(variant, {
        id: `stockx:${variant}`,
        source_id: 'stockx',
        // Each size is checked on its own, so it counts as its own product.
        product_id: `${p.productId}.${variant}`,
        title: titled(name, fit),
        brand: brandOf(p.brand, name),
        category: shoeType(name, brandOf(p.brand, name), 'stockx'),
        fit,
        size_system: 'US',
        size: watch.size,
        width,
        colour: (p.productAttributes?.colorway || p.productAttributes?.color || '').slice(0, 80),
        price,
        reference_price: null,
        currency: 'USD',
        image: '',
        url: `https://stockx.com/${p.urlKey}?size=${encodeURIComponent(watch.size)}`,
        available: 1,
        checked_at: now,
      });
    }
  }
  return { offers: [...offers.values()], skipped };
}

export async function collectMarketplace(env: Env, source: { id: string; name: string }, now: string) {
  const watches = usableWatches((await env.DB.prepare("SELECT * FROM watches WHERE active=1 AND size_system='US'").all<Watch>()).results),
    { offers, skipped } = await (source.id === 'ebay' ? collectEbay : collectStockx)(env, watches, now);
  return { offers, complete: !skipped, rejected: 0, seen: offers.length, held: 0 };
}
// A fresh look at one listing just before an email goes out.
export async function verifyMarketplace(env: Env, offer: Offer, now: string): Promise<Offer[]> {
  if (!marketplaceReady(env, offer.source_id)) throw new Error('This shop is not connected');
  if (offer.source_id === 'ebay') {
    const item = (await ebay(env, `item/${encodeURIComponent(offer.product_id)}`)) as EbayItem | null,
      checked = item && ebayOffer(item, offer.title.replace(/ (?:Wom|M)en’s Shoes$/, ''), [], now);
    if (!checked) throw new Error('This listing ended or no longer meets the rules');
    return [checked];
  }
  const [product, variant] = offer.product_id.split('.'),
    price = stockxPrice(await stockx(env, `/catalog/products/${product}/variants/${variant}/market-data?currencyCode=USD`));
  return [{ ...offer, price: price ?? offer.price, available: price === null ? 0 : 1, checked_at: now }];
}
