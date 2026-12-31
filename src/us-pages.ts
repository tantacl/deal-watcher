import { matches, type Offer, type Watch } from './types';
import { retailerPage, RetailerRequestError } from './retailer-http';
import { StoreUnavailableError } from './sources';
import { browsed, type Shop } from './store-list';
import { shoeType } from './shoe-type';
import { brandName } from './us-shops';
import { usSize, usWidth, widthInTitle } from './us-sizes';
// Stores without a product feed. Their site map names every shoe; only pages
// for watched shoes, plus a turn-by-turn part of some brands' own shoes, are opened.
interface Found { name: string; fit: string; shoe: boolean }
interface Chain {
  brand?: string;
  maps: string[];
  // Site maps that list further site maps.
  index?: RegExp;
  page: RegExp;
  read(html: string, url: string): Row[];
}
export interface Row {
  key: string; title: string; brand: string; fit: string; size: string; width: string | null; color: string;
  price: number | null; list: number | null; image: string; url: string; inStock: boolean;
}
const mostWatched = 60, browsedPerCheck = 100, timeLimit = 5 * 60000;
export const cents = (dollars: unknown) => {
  const n = Math.round(Number(dollars) * 100);
  return dollars !== null && dollars !== '' && Number.isFinite(n) && n > 0 && n <= 150000 ? n : null;
};
const plain = (s: string) => s.replace(/&quot;/g, '"').replace(/&#0?39;|&#x27;|&rsquo;/g, '’').replace(/&amp;/g, '&').replace(/&#174;|&reg;/g, '®').replace(/\s+/g, ' ').trim();
const nameCase = (s: string) => s.toLowerCase().replace(/(^|[\s/(-])([a-z])/g, (_, gap: string, c: string) => gap + c.toUpperCase());
export const fitWord = (s: string) =>
  /\b(kids?|youth|junior|boys?|girls?|toddlers?|infants?|(?:pre|grade)[ -]?school|baby|big kid|little kid)\b/i.test(s) ? 'kids'
    : /\bwom[ae]n[’']?s?\b/i.test(s) ? (/\bm[ae]n[’']?s?\b/i.test(s) ? 'unisex' : 'women')
      : /\bm[ae]n[’']?s?\b/i.test(s) ? 'men' : 'unisex';
const footwear = /\b(shoes?|sneakers?|boots?|booties|sandals?|slides?|clogs?|cleats?|slippers?|loafers?|oxfords?|moccasins?|mules?|flip flops?|trainers?)\b/i;
// The JSON value that starts at `at`, inside a longer script.
export function valueAt(text: string, at: number) {
  let depth = 0, quoted = false, end = at;
  if (at < 0) throw new Error('Product details missing');
  for (; end < text.length; end++) {
    const c = text[end];
    if (quoted) { if (c === '\\') end++; else if (c === '"') quoted = false; }
    else if (c === '"') quoted = true;
    else if (c === '{' || c === '[') depth++;
    else if ((c === '}' || c === ']') && --depth === 0) break;
  }
  return JSON.parse(text.slice(at, end + 1));
}
const after = (text: string, marker: string) => { const at = text.indexOf(marker); return at < 0 ? -1 : at + marker.length; };
const flight = (html: string) => [...html.matchAll(/self\.__next_f\.push\(\[1,"((?:[^"\\]|\\.)*)"\]\)/g)].map((m) => JSON.parse(`"${m[1]}"`)).join('');
const nextData = (html: string) => JSON.parse(html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/)?.[1] ?? 'null') ?? (() => { throw new Error('Product details missing'); })();
function details(html: string): Record<string, any> {
  for (const m of html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/g)) {
    try {
      const all = [JSON.parse(m[1])].flat().flatMap((x) => x?.['@graph'] ?? x), product = all.find((x) => ['Product', 'ProductGroup'].includes(x?.['@type']));
      if (product?.name) return product;
    } catch {}
  }
  throw new Error('Product details missing');
}
const dollars = (currency: unknown) => { if (currency !== 'USD') throw new Error('US dollar price not confirmed'); };
const link = (base: string, path: string) => new URL(path, base).href;
// "Mens 6.5", "M12", "W7", "07.5" or the usual styles, as [department, size] pairs.
export function sizesOf(raw: string, fit: string): [string, string][] {
  const text = raw.trim().toUpperCase().replace(/WOMEN[’']?S/g, 'W').replace(/MEN[’']?S/g, 'M'), size = usSize(text.replace(/^(?:M|W)\s*(?=\d+(?:\.\d)?$)/, '')),
    own = /^W/.test(text) ? 'women' : /^M/.test(text) ? 'men' : '';
  if (!size) return [];
  if (size.plain) {
    const to = own || (fit === 'unisex' ? 'men' : fit);
    return fit === 'men' || fit === 'women' ? (to === fit ? [[fit, size.plain]] : []) : [[to, size.plain]];
  }
  return [...(fit === 'women' ? [] : [['men', size.men!] as [string, string]]), ...(fit === 'men' ? [] : [['women', size.women!] as [string, string]])];
}
const footLocker = (origin: string): Chain => ({
  maps: [`${origin}/products-sitemap.xml`],
  page: /^\/product\/model\/([a-z0-9-]+)\/\d+\.html$/,
  read(html, url) {
    const data = valueAt(html, html.indexOf('{', after(html, 'STATE_FROM_SERVER:'))).api.productDetails.getDetails.data, { model } = data;
    if (!(model.productHierarchy?.productTypes ?? []).some((t: string) => /shoe|boot|sandal|footwear/i.test(t))) return [];
    const fit = fitWord(`${model.genders.join(' ')} ${String(model.name).split(' - ').at(-1)}`), slug = new URL(url).pathname.split('/').at(-2);
    if (!/"priceCurrency":\s*"USD"/.test(html)) dollars('');
    return data.styleVariants.flatMap((v: any) => sizesOf(v.size, fit).map(([to, size]) => ({
      key: `${v.sku}:${to}:${size}`, title: plain(model.name).replace(/\s+-\s+[^-]*$/, ''), brand: model.brand, fit: to, size, width: widthInTitle(`${model.name} ${v.description ?? ''}`, to), color: v.color,
      price: cents(v.price.salePrice), list: cents(v.price.listPrice), image: `https://images.footlocker.com/is/image/EBFL2/${v.sku}`, url: link(url, `/product/${slug}/${v.sku}.html`),
      inStock: v.active && v.inventory.inventoryAvailable === true && v.inventory.inventoryAvailableForShip === true && !v.inventory.preSell && !v.inventory.backOrder,
    })));
  },
});
export const chains: Record<string, Chain> = {
  footlocker: footLocker('https://www.footlocker.com'),
  champs: footLocker('https://www.champssports.com'),
  nike: {
    brand: 'Nike', maps: ['https://www.nike.com/sitemap-v2-pdp-en-us.xml'], page: /^\/t\/([a-z0-9-]+)-[A-Za-z0-9]{6,12}$/,
    read(html) {
      const groups = nextData(html).props.pageProps.productGroups as any[];
      return groups.flatMap((g) => Object.values(g.products) as any[]).filter((p) => p.productType === 'FOOTWEAR').flatMap((p) => {
        dollars(p.prices.currency);
        const has = (g: string) => p.genders.includes(g), fit = has('MEN') === has('WOMEN') ? (has('MEN') ? 'unisex' : 'kids') : has('MEN') ? 'men' : 'women';
        return fit === 'kids' ? [] : p.sizes.flatMap((s: any) => sizesOf(s.localizedLabel || s.label, fit).map(([to, size]) => ({
          key: `${p.styleColor}:${to}:${size}`, title: plain(p.productInfo.fullTitle ?? p.productInfo.title), brand: p.brands?.includes('Jordan') && !p.brands.includes('Nike') ? 'Jordan' : 'Nike', fit: to, size,
          width: widthInTitle(p.productInfo.title, to), color: p.colorDescription, price: cents(p.prices.currentPrice), list: cents(p.prices.initialPrice),
          image: p.contentImages?.[0]?.properties?.squarish?.url ?? p.contentImages?.[0]?.properties?.portrait?.url ?? '', url: p.pdpUrl.url,
          inStock: p.statusModifier === 'BUYABLE_BUY' && s.status === 'ACTIVE',
        })));
      });
    },
  },
  puma: {
    brand: 'Puma', maps: ['https://us.puma.com/sitemaps/urls/us/sitemap_index.xml'], index: /^\/sitemaps\/urls\/us\/sitemap_\d+\.xml$/, page: /^\/us\/en\/pd\/([a-z0-9-]+)\/\d+$/,
    read(html, url) {
      const state = nextData(html).props.urqlState, product = (Object.values(state) as any[]).map((q) => JSON.parse(q.data ?? 'null')?.product).find((p) => p?.variations);
      if (!product) throw new Error('Product details missing');
      if (product.productDivision !== 'Footwear') return [];
      if (!/"priceCurrency":\s*"USD"/.test(html)) dollars('');
      const named = fitWord(product.name), fit = named === 'unisex' ? 'men' : named;
      if (fit === 'kids') return [];
      // The page doesn't list sizes, so these are the brand's usual ones.
      const sizes = fit === 'men' ? ['7', '7.5', '8', '8.5', '9', '9.5', '10', '10.5', '11', '11.5', '12', '13', '14'] : ['5.5', '6', '6.5', '7', '7.5', '8', '8.5', '9', '9.5', '10', '11'];
      return product.variations.flatMap((v: any) => sizes.map((size) => ({
        key: `${v.id}:${size}`, title: plain(product.name), brand: 'Puma', fit, size, width: widthInTitle(product.name, fit), color: v.colorName,
        price: cents(v.productPrice?.promotionPrice ?? v.salePrice ?? v.price), list: cents(v.price), image: (v.preview ?? '').replace('w_2000,h_2000', 'w_600,h_600'), url: `${url}?swatch=${encodeURIComponent(v.colorValue)}`, inStock: v.orderable === true,
      })));
    },
  },
  underarmour: {
    brand: 'Under Armour', maps: ['https://www.underarmour.com/en-us/sitemap_0-product.xml'], page: /^\/en-us\/p\/([a-z0-9_.-]+)\/\d+\.html$/,
    read(html, url) {
      const data = flight(html), ld = details(html), title = plain(ld.alternateName ?? ld.name), fit = fitWord(title);
      if (!footwear.test(title) || fit === 'kids') return [];
      dollars(ld.offers?.priceCurrency);
      const variants = valueAt(data, after(data, '"variants":')) as any[],
        names = new Map([...data.matchAll(/"color":"(\d+)","orderable":(?:true|false),"name":"([^"]*)"(?:,"hideColorway":(?:true|false))?(?:,"colorway":"([^"]*)")?/g)].map((m) => [m[1], m[3] || m[2]])),
        images = new Map((ld.hasVariant ?? []).map((v: any) => [String(v.sku).split('-')[1], String(v.image ?? '')]));
      return variants.flatMap((v) => sizesOf(v.size, fit).map(([to, size]) => ({
        key: `${v.sku}:${to}`, title, brand: 'Under Armour', fit: to, size, width: v.sizePreferenceOption?.extendedSize ? usWidth(v.sizePreferenceOption.extendedSize, to) : widthInTitle(title, to), color: names.get(v.color) ?? '',
        price: cents(v.prices.sale), list: cents(v.prices.list), image: images.get(v.color) as string ?? '', url: `${url}?dwvar_${v.style}_color=${v.color}`, inStock: v.orderable && v.inventory.orderable && !v.inventory.preorderable && v.inventory.ats > 0,
      })));
    },
  },
  zappos: {
    maps: ['https://www.zappos.com/sitemap/product_index.xml'], index: /^\/sitemap\/product\/pdp-sitemap-[\d-]+\.xml\.gz$/, page: /^\/p\/([a-z0-9-]+)\/product\/\d+$/,
    read(html, url) {
      const data = flight(html), ld = details(html), colors = valueAt(data, after(data, '"allColorVariants":')) as Record<string, any>, id = url.split('/').pop(), slug = new URL(url).pathname.split('/')[2];
      if (!/shoe|boot|sandal|slipper|sneaker|clog|loafer|oxford|heel|flat|running|hiking/i.test(`${ld.category ?? ''} ${slug}`)) return [];
      dollars(ld.offers?.priceCurrency);
      const images = new Map(((valueAt(data, after(data, '"availableColors":')) as any[]) ?? []).map((c) => [String(c.colorId), c.imageUrl]));
      return Object.entries(colors).flatMap(([code, c]) => c.allStockItems.flatMap((s: any) => {
        const fit = { mens: 'men', womens: 'women' }[s.airplaneSizing?.gender as string] ?? fitWord(slug.replaceAll('-', ' '));
        if (s.airplaneSizing?.ageGroup !== 'adult' || fit === 'kids') return [];
        return sizesOf(String(s.sizes?.US ?? (s.sizeType === 'US' ? s.sizeDisplayText : '')), fit).map(([to, size]) => ({
          key: `${s.stockId}:${to}`, title: `${plain(ld.name)} ${to === 'men' ? 'Men’s' : 'Women’s'} Shoes`, brand: plain(ld.brand?.name ?? ''), fit: to, size, width: usWidth(String(s.width ?? ''), to), color: plain(c.colorName ?? ''),
          price: cents(String(s.price).replace(/[$,]/g, '')), list: cents(String(s.originalPrice).replace(/[$,]/g, '')), image: images.get(code) ?? '', url: link(url, `/product/${id}/color/${code}`), inStock: s.isOutOfStock === false && Number(s.onHand) > 0,
        }));
      }));
    },
  },
  journeys: {
    maps: ['https://www.journeys.com/sitemap_xml'], page: /^\/product\/([a-z0-9-]+)-\d{5,7}$/,
    read(html, url) {
      const ld = details(html), skus = valueAt(html, after(html, '"SKUs":')) as any[], name = plain(ld.name), fit = fitWord(name);
      if (fit === 'kids') return [];
      dollars(ld.hasVariant?.[0]?.offers?.priceCurrency);
      return skus.flatMap((s) => sizesOf(String(s.Size1), fit).map(([to, size]) => ({
        key: `${s.OID}:${to}`, title: name.replace(/\s+-\s+.*$/, ''), brand: ld.brand?.name ?? html.match(/'brand':\s*'([^']+)'/)?.[1] ?? '', fit: to, size, width: usWidth(String(s.SKU).split('/')[2] ?? '', to), color: s.Color || ld.color || '',
        price: cents(s.Price), list: cents(s.ListPrice), image: [ld.image].flat()[0] ?? '', url, inStock: s.Status === 1 && !s.Deleted && s.QuantityInStock > 0,
      })));
    },
  },
  hibbett: {
    maps: ['https://www.hibbett.com/sitemap_0-product.xml', 'https://www.hibbett.com/sitemap_1-product.xml'], page: /^\/([a-z0-9-]+)\/[A-Z0-9]+\.html$/,
    read(html, url) {
      const ld = details(html), full = plain(ld.name), color = full.match(/["“”]([^"“”]+)["“”]/)?.[1] ?? ld.color ?? '', title = full.replace(/\s*["“”][^"“”]+["“”]\s*/, ' '), fit = fitWord(title);
      if (!footwear.test(title) || fit === 'kids') return [];
      dollars(ld.offers?.priceCurrency);
      const list = html.match(/class="price-standard"[^>]*>\s*\$?([\d.]+)/)?.[1];
      return [...html.matchAll(/<li class="(selectable|unselectable)(?: selected)? size"[^>]*>([\s\S]*?)<\/li>/g)].flatMap((m) => {
        const raw = m[2].match(/&quot;title&quot;:&quot;([\d.]+)&quot;/)?.[1] ?? m[2].replace(/<[^>]*visually-hidden[^>]*>[^<]*<\/span>/g, '').replace(/<[^>]*>/g, '').trim();
        return sizesOf(raw, fit).map(([to, size]) => ({
          key: `${ld.sku}:${to}:${size}`, title, brand: ld.brand?.name ?? '', fit: to, size, width: widthInTitle(title, to), color, price: cents(ld.offers.price), list: cents(list ?? ''), image: [ld.image].flat()[0] ?? '', url, inStock: m[1] === 'selectable',
        }));
      });
    },
  },
  rackroom: {
    maps: ['https://www.rackroomshoes.com/medias/product-en-US.xml'], page: /^\/p\/([a-z0-9-]+)\/\d+$/,
    read(html, url) {
      const state = valueAt(html, html.indexOf('{', after(html, 'id="ng-state"')))['cx-state'].product.details.entities[url.split('/').pop()!], about = state.details.value, name = nameCase(plain(about.name)), fit = fitWord(name);
      if (fit === 'kids') return [];
      return state.variants.value.variantOptions.flatMap((v: any) => {
        dollars(v.priceData.currencyIso);
        return sizesOf(v.size, fit).map(([to, size]) => ({
          key: `${v.code}:${to}`, title: name, brand: about.brand ?? '', fit: to, size, width: usWidth(String(v.width ?? ''), to), color: nameCase([v.colorPrimary, v.colorSecondary].filter(Boolean).join('/')),
          price: cents(v.priceData.value), list: null, image: about.images?.PRIMARY?.zoom?.url ?? '', url, inStock: v.pdpAvailability?.hasShippingAvailability === true,
        }));
      });
    },
  },
  skechers: {
    brand: 'Skechers', maps: ['https://www.skechers.com/sitemap_0-product.xml'], page: /^\/([a-z0-9.,%-]+)\/[A-Z0-9]+_[A-Z0-9]+\.html$/,
    read(html, url) {
      const ld = details(html), fit = ({ Male: 'men', Female: 'women' } as Record<string, string>)[ld.gender];
      if (!fit || ld.ageGroup !== 'Adult') return [];
      dollars(ld.offers?.priceCurrency);
      const list = html.match(/"originalPrice":\s*"?([\d.]+)/)?.[1] ?? html.match(/&quot;originalPrice&quot;:\s*([\d.]+)/)?.[1], shown = html.match(/<button class="[^"]*button-select-width[^"]*\bselected\b[^"]*"\s+aria-label="Select Width ([^"]+)"/)?.[1] ?? '';
      return [...html.matchAll(/<button class="([^"]*button-select-size[^"]*)"\s+aria-label="Select Size ([^"]+)"/g)].flatMap((m) => sizesOf(m[2], fit).map(([to, size]) => ({
        key: `${ld.sku}:${size}`, title: `${plain(ld.name)} ${fit === 'men' ? 'Men’s' : 'Women’s'} Shoes`, brand: 'Skechers', fit: to, size, width: usWidth(shown, to), color: nameCase(ld.color ?? ''),
        price: cents(ld.offers.price), list: cents(list ?? ''), image: ([ld.image].flat()[0] ?? '').replace('width=auto', 'width=600'), url, inStock: !m[1].includes('unselectable'),
      })));
    },
  },
  crocs: {
    brand: 'Crocs', maps: ['https://www.crocs.com/sitemap.xml'], page: /^\/p\/([a-z0-9-]+)\/\d+\.html$/,
    read(html, url) {
      const data = flight(html), ld = details(html), id = url.match(/(\d+)\.html$/)![1], title = plain(ld.name);
      if (fitWord(title) === 'kids') return [];
      dollars(ld.offers?.priceCurrency);
      const names = new Map([...data.matchAll(/"name":"([^"]+)","value":"([A-Z0-9]{3})"/g)].map((m) => [m[2], m[1]]));
      return (valueAt(data, after(data, '"variants":')) as any[]).flatMap((v) => sizesOf(String(v.variationValues?.size ?? ''), 'unisex').map(([to, size]) => ({
        key: `${v.productId}:${to}`, title, brand: 'Crocs', fit: to, size, width: 'standard', color: names.get(v.variationValues.color) ?? '',
        price: cents(v.price), list: cents(v.retailPrice), image: `https://media.crocs.com/images/t_standard/products/${id}_${v.variationValues.color}_ALT100/crocs`, url: `${url}?cgid=&color=${v.variationValues.color}`.replace('cgid=&', ''), inStock: v.orderable === true && v.ats > 0 && !v.comingSoon,
      })));
    },
  },
  clarks: {
    brand: 'Clarks', maps: ['https://www.clarks.com/en-us/pdp-sitemap.xml'], page: /^\/en-us\/([a-z0-9-]+)\/\d+-p$/,
    read(html, url) {
      const p = nextData(html).props.pageProps.product, fit = fitWord((p.gender ?? []).join(' '));
      if (p.commercetoolsType !== 'shoe' || p.isSellerProduct || fit === 'kids') return [];
      return p.variants.flatMap((v: any) => {
        const price = v.price?.[0];
        dollars(price?.actualPrice?.currencyCode);
        return sizesOf(v.size, fit).map(([to, size]) => ({
          key: `${v.sku}:${to}`, title: `${plain(p.name)} ${to === 'men' ? 'Men’s' : 'Women’s'} Shoes`, brand: 'Clarks', fit: to, size, width: usWidth(String(v.fitLabel ?? ''), to), color: p.mediumColor ?? p.color ?? '',
          price: price.actualPrice.centAmount, list: price.wasPrice?.centAmount ?? null, image: p.imageUrls?.[0] ?? '', url, inStock: v.stock.status === 'inStock' && v.stock.availableQuantity > 0,
        }));
      });
    },
  },
};
export function foundPage(id: string, value: string): Found | null {
  const chain = chains[id];
  let url: URL;
  try { url = new URL(value); } catch { return null; }
  const slug = url.origin === new URL(chain.maps[0]).origin && !url.search ? url.pathname.match(chain.page)?.[1] : null;
  if (!slug) return null;
  const name = `${chain.brand ?? ''} ${decodeURIComponent(slug).replace(/[-_]+/g, ' ')}`.trim();
  return { name, fit: fitWord(name), shoe: footwear.test(name) };
}
const locations = (xml: string) => [...xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)].map((m) => m[1].replaceAll('&amp;', '&'));
const nameMatches = (w: Watch, id: string, url: string, found: Found, now: string) =>
  matches({ ...w, colour: '', min_discount: 0, budget: 1 }, { id: url, source_id: id, product_id: url, title: found.name, brand: '', category: w.category, fit: found.fit, size_system: 'US', size: w.size, width: w.width, colour: '', price: 1, reference_price: null, currency: 'USD', image: '', url, available: 1, checked_at: now });
export function toOffers(source: Shop, url: string, rows: Row[], now: string): Offer[] {
  return rows.flatMap((r) => r.price === null || !r.width || !r.title ? [] : [{
    id: `${source.id}:${r.key}`, source_id: source.id, product_id: new URL(url).pathname, title: r.title, brand: brandName(r.brand || source.name), category: shoeType(r.title, brandName(r.brand || source.name), source.id), fit: r.fit, size_system: 'US', size: r.size, width: r.width,
    colour: r.color, price: r.price, reference_price: r.list && r.list > r.price ? r.list : null, currency: 'USD', image: r.image.startsWith('https://') ? r.image : '', url: r.url, available: r.inStock ? 1 : 0, checked_at: now,
  }]);
}
// Pages this check has dealt with, so a shoe whose markdown ended, or that is
// gone, doesn't keep its price from an earlier check.
export const settledPages = new Set<string>();
export async function collectPages(source: Shop, watches: Watch[], now: string) {
  const chain = chains[source.id], stop = Date.now() + timeLimit, models = watches.filter((w) => w.kind === 'model' && w.active);
  const result = new Map<string, Offer>();
  let seen = 0, held = 0, rejected = 0, unread = 0, missed = 0;
  // Nothing watched means nothing to look up at the stores that aren't browsed.
  if (!models.length && !browsed(source.id)) return { offers: [] as Offer[], complete: true, rejected, seen, held };
  try {
    let links: string[] = [];
    for (const map of chain.maps) links.push(...locations(await retailerPage(map)));
    if (chain.index) {
      const maps = links.map((l) => new URL(l)).filter((l) => l.origin === new URL(source.url).origin && chain.index!.test(l.pathname));
      links = [];
      for (const map of maps) links.push(...locations(await retailerPage(map.href)));
    }
    const pages = [...new Set(links)].flatMap((url) => { const found = foundPage(source.id, url); return found && found.fit !== 'kids' ? [{ url, found }] : []; });
    if (!pages.length) throw new Error(`${source.name} product list missing`);
    const wanted = pages.filter((p) => models.some((w) => nameMatches(w, source.id, p.url, p.found, now))).slice(0, mostWatched).map((p) => p.url);
    let browse: string[] = [];
    if (browsed(source.id)) {
      // Each check takes the next part, so all of them come around in turn.
      const men = pages.filter((p) => p.found.shoe && p.found.fit !== 'women').map((p) => p.url).sort(), parts = Math.max(1, Math.ceil(men.length / browsedPerCheck)), part = Math.floor(Date.now() / (12 * 3600000)) % parts;
      browse = men.filter((_, i) => i % parts === part);
    }
    for (const url of new Set([...wanted, ...browse])) {
      if (Date.now() > stop) break;
      let html: string;
      try { html = await retailerPage(url); } catch (error) {
        // A shoe that is gone, or one slow page, doesn't hide the rest.
        if (error instanceof RetailerRequestError && !error.message.includes('paused:') && (seen || error.message.startsWith('Retailer HTTP'))) { if (/HTTP (3\d\d|404|410)/.test(error.message)) { settledPages.add(`${source.id}:${new URL(url).pathname}`); held++; } else missed++; continue; }
        if (result.size && error instanceof RetailerRequestError) break;
        throw error;
      }
      seen++;
      try {
        const rows = chain.read(html, url), offers = toOffers(source, url, rows, now);
        // Sizes were listed, but none made sense: the store changed how it writes them.
        if (rows.length && !offers.length) { unread++; continue; }
        settledPages.add(`${source.id}:${new URL(url).pathname}`);
        if (!offers.length) held++;
        for (const o of offers) result.set(o.id, o);
      } catch { rejected++; }
    }
  } catch (error) {
    if (error instanceof RetailerRequestError) throw new StoreUnavailableError(error.message);
    throw error;
  }
  // Nothing usable from a store that has the shoe is a failure, not "none in stock".
  if (!result.size && rejected + unread + missed) throw new Error(`Shoe pages couldn’t be read: ${rejected + unread + missed}`);
  if (rejected > Math.max(1, seen * 0.3)) throw new Error(`${rejected} of ${seen} shoe pages couldn’t be read; snapshot quarantined`);
  return { offers: [...result.values()], complete: true, rejected: rejected + unread, seen, held: held + missed };
}
// Fresh price and stock for one shoe, just before an alert goes out.
export async function verifyPage(offer: Offer, source: Shop, now: string) {
  const url = new URL(offer.product_id, source.url).href;
  if (!foundPage(source.id, url)) throw new Error('Product URL did not pass the allowlist');
  const offers = toOffers(source, url, chains[source.id].read(await retailerPage(url), url), now);
  if (!offers.length) throw new Error('No verified shoe sizes');
  return offers;
}
