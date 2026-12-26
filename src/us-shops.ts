import type { Offer } from './types';
import { cents, isProduct, StoreUnavailableError, type Product, type sources } from './sources';
import { retailerPage, RetailerRequestError } from './retailer-http';
import { usSize, usWidth, widthInTitle } from './us-sizes';
type Source = (typeof sources)[number];
const notShoes = /\b(socks?|insoles?|gaiters?|shoe ?laces|lace pack|shoe trees?|cleaner|cleaning kit|gift cards?|t-?shirts?|hoodies?|shorts|pants|jackets?|hats?|backpacks?|jibbitz)\b/i;
const kids = (title: string) =>
  /\b(kids?|youth|junior|boys?|girls?|toddlers?|infants?|crib|(?:grade|pre)[ -]?school)\b/i.test(title.replace(/a few good kids/i, '')) || /\((?:GS|PS|TD)\)|\b(?:GS|TD)\b/.test(title);
// Boots and sandals are named by what they are; other shoes by their use.
export const shoeType = (text: string) =>
  /\b(boots?|booties|chukkas?)\b/i.test(text) ? 'boots' : /\b(sandals?|slides?|flip[ -]?flops?|clogs?|slippers?)\b/i.test(text) ? 'sandals' : /\btrail\b/i.test(text) ? 'trail' : 'unknown';
const brandNames: Record<string, string> = { 'HOKA ONE ONE': 'HOKA', 'KSWISS-US': 'K-SWISS', STEVEMADDEN: 'STEVE MADDEN', 'JORDAN BRAND': 'JORDAN', 'AIR JORDAN': 'JORDAN', UNDERARMOUR: 'UNDER ARMOUR', DCSHOECO: 'DC SHOES', DCSHOECOUSA: 'DC SHOES', NEWBALANCE: 'NEW BALANCE', 'ON RUNNING': 'ON', 'ADIDAS ORIGINALS': 'ADIDAS', 'ADIDAS Y-3': 'Y-3', 'NIKE SB': 'NIKE', 'CLARKS ORIGINALS': 'CLARKS', 'DR MARTENS': 'DR. MARTENS', LEVIS: 'LEVI’S', "LEVI'S": 'LEVI’S' };
export const brandName = (vendor: string) => brandNames[vendor.trim().toUpperCase()] ?? vendor.trim().toUpperCase();
const notColor = /^(?:(?:wo)?m[ae]n[’']?s?|unisex|kids|gs|ps|td|(?:extra )?wide|narrow|[24]?e|d|b)$/i;
const slug = (s: string) => s.normalize('NFKD').toLowerCase().replace(/[’'™®©\u0300-\u036f]|tm\b/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
// Many shops make each color its own product and name the color in the title.
export function namedColor(p: Product, where: Source['color']): { title: string; color: string } {
  const title = p.title.replace(/\s+/g, ' ').trim(),
    split = (pattern: RegExp) => { const m = title.match(pattern); return m && !notColor.test(m[2].trim()) ? { title: m[1].trim(), color: m[2].trim() } : { title, color: '' }; };
  if (where === 'parentheses') return split(/^(.+?)\s*\(([^()]+)\)$/);
  if (where === 'dash') { const found = split(/^(.+)\s[-–]\s+([^–]+?)$/); return found.color ? found : split(/^(.+?)\s+["“]([^"”]+\s\/\s[^"”]+)["”]$/); }
  if (where === 'in') return split(/^(.+?)\s+in\s+(.+)$/i);
  if (where === 'pipes') { const parts = title.split('|').map((s) => s.trim()); return parts.length === 3 ? { title: `${parts[1]}${/-X?W$/.test(parts[0]) ? (parts[0].endsWith('XW') ? ' Extra Wide' : ' Wide') : ''}`, color: parts[2] } : { title, color: '' }; }
  // "billfish-boat-shoe-dark-brown" for a shoe called Billfish Boat Shoe.
  if (where === 'link') { const name = slug(title); return { title, color: p.handle.startsWith(`${name}-`) ? p.handle.slice(name.length + 1).replace(/-?\d+$/, '').replaceAll('-', ' ').replace(/(^|\s)[a-z]/g, (c) => c.toUpperCase()) : '' }; }
  // The description opens with "Brown Shoes".
  if (where === 'description') return { title, color: String(p.body_html ?? '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().match(/^([A-Z][a-z]+(?:(?:\s|\s?\/\s?|\s?-\s?)[A-Z][a-z]+){0,4}) (?:Shoes|Boots|Sneakers|Slides|Sandals|Clogs|Mules)\b/)?.[1] ?? '' };
  if (where === 'tag') {
    const tags = Array.isArray(p.tags) ? p.tags : String(p.tags ?? '').split(',');
    for (const t of tags) { const m = String(t).trim().match(/^(?:colordescription_|maincolor-)(.+)$/i) ?? String(t).match(/~\s*Color::\s*(.+)$/i); if (m) return { title, color: m[1].trim() }; }
  }
  return { title, color: '' };
}

// The shop's own collection is the evidence that these are shoes; `collection`
// also tells road from trail.
export function normalizeUs(p: Product, source: Source, now: string, collection = ''): Offer[] {
  if (!isProduct(p) || notShoes.test(p.title)) return [];
  const sizeOption = p.options.find((o) => /size|sizing/i.test(o.name));
  if (!sizeOption) return [];
  const colorOption = p.options.find((o) => /colou?r|style/i.test(o.name));
  const widthOption = p.options.find((o) => /width|^shoe fit$/i.test(o.name));
  const named = namedColor(p, source.color),
    // "Air Force 1 - Mens", and "PONCE BLACK" where the color is Black.
    titleFor = (color: string) => {
      const title = named.title.replace(/\s+-\s+(?:wo)?m[ae]n[’']?s$/i, ''), short = color && title.toLowerCase().endsWith(` ${color.toLowerCase()}`) ? title.slice(0, -color.length).trim() : title;
      return /[a-z]{2}/i.test(short) ? short : title;
    };
  const tags = (Array.isArray(p.tags) ? p.tags : String(p.tags ?? '').split(',')).map((t) =>
    String(t).trim().toLowerCase(),
  );
  const has = (words: RegExp) => words.test(p.title.replace(/\bwmns?\b|\(w\)/gi, 'Women'));
  const tagged = (name: string) => tags.includes(name);
  const taggedFit = (...names: string[]) => names.some((n) => tags.some((t) => t.replace(/[’']/g, '') === n || t === `gender_${n}` || t === `department_${n}` || t === `gender:${n}` || t === `gender:${n}s`));
  const forWomen = taggedFit('women', 'womens'), forMen = taggedFit('men', 'mens');
  // A men's section settles the department only when the shoe itself doesn't say.
  const section = /(^|-)wom[ae]ns?(-|$)/.test(collection) ? 'women' : /(^|-)m[ae]ns?(-|$)/.test(collection) ? 'men' : 'unknown';
  const fit = kids(p.title)
    ? 'kids'
    : has(/\b(unisex|all[ -]gender)\b/i) || (has(/\bwom[ae]n/i) && has(/\bm[ae]n/i))
      ? 'unisex'
      : has(/\bwom[ae]n/i)
        ? 'women'
        : has(/\bm[ae]n/i)
          ? 'men'
          : forWomen !== forMen
            ? forWomen
              ? 'women'
              : 'men'
            : section;
  const type = shoeType(`${p.title} ${p.product_type}`);
  const category =
    type === 'boots' || type === 'sandals'
      ? type
      : has(/\btrail\b/i) || /trail/.test(collection) || tagged('trail')
      ? 'trail'
      : tagged('racing')
        ? 'race'
        : tagged('stability') || tagged('support')
          ? 'stability'
          : /road/.test(collection) || tagged('neutral')
            ? 'daily'
            : 'unknown';
  return p.variants.flatMap((v) => {
    if (!v || !Number.isSafeInteger(v.id) || v.id <= 0 || typeof v.available !== 'boolean') return [];
    const options = [v.option1, v.option2, v.option3];
    const option = (o?: { position: number }) => String((o && options[o.position - 1]) ?? '').trim();
    const size = usSize(option(sizeOption).replace(/^(?:wo)?men[’']?s\s+(?=\d)/i, '')),
      price = cents(v.price),
      reference = cents(v.compare_at_price);
    if (!size || price === null) return [];
    // A dual-labeled size belongs to the listed department, or to both when the
    // shop doesn't name one.
    // A unisex shoe with plain sizes in a men's section is sold in men's sizes.
    const plainFit = fit === 'unisex' && section === 'men' ? 'men' : fit;
    const entries: { fit: string; size: string; suffix: string }[] = size.plain
      ? plainFit === 'unknown' || plainFit === 'unisex'
        ? []
        : [{ fit: plainFit, size: size.plain, suffix: '' }]
      : [
          ...(fit === 'women' || fit === 'kids' ? [] : [{ fit: 'men', size: size.men!, suffix: ':m' }]),
          ...(fit === 'men' || fit === 'kids' ? [] : [{ fit: 'women', size: size.women!, suffix: ':w' }]),
        ];
    // The product's first photo is only right if there is just one color.
    const oneColor = !colorOption || new Set(p.variants.map((x) => (x as unknown as Record<string, unknown>)[`option${colorOption.position}`])).size < 2;
    const image = v.featured_image?.src ?? (oneColor ? p.images[0]?.src : '') ?? '';
    return entries.flatMap((entry) => {
      const width = widthOption ? usWidth(option(widthOption), entry.fit) : widthInTitle(named.title, entry.fit);
      if (!width) return [];
      return [
        {
          id: `${source.id}:${v.id}${entry.suffix}`,
          source_id: source.id,
          product_id: String(p.id),
          title: titleFor(option(colorOption)),
          brand: brandName(p.vendor),
          category,
          fit: entry.fit,
          size_system: 'US',
          size: entry.size,
          width,
          colour: named.color || option(colorOption).replace(/^-$/, ''),
          price,
          reference_price: reference && reference > price ? reference : null,
          currency: 'USD',
          image: image.startsWith('//') ? `https:${image}` : image,
          url: `${source.url}/products/${encodeURIComponent(p.handle)}?variant=${v.id}`,
          available: v.available ? 1 : 0,
          checked_at: now,
        },
      ];
    });
  });
}

// Shops can switch currency by visitor location. Never store a price unless the
// shop itself says it is a US store charging US dollars.
async function confirmUsDollars(source: Source) {
  const shop = JSON.parse(await retailerPage(`${source.url}/meta.json`)) as Record<string, unknown>;
  if (shop.country !== 'US' || shop.currency !== 'USD')
    throw new Error(`${source.name} did not confirm US dollar prices`);
}

export async function collectUs(source: Source, now: string) {
  const result = new Map<string, Offer>();
  let rejected = 0,
    seen = 0,
    held = 0;
  try {
    await confirmUsDollars(source);
    // Some shops send very large product records, so their pages are kept shorter.
    const pageSize = { fit2run: 50, runnersplus: 50, heartbreak: 100 }[source.id as string] ?? 250;
    for (const collection of source.collections) {
      const ids = new Set<number>();
      for (let page = 1; ; page++) {
        if (page > 40) throw new Error('Collection exceeded 10,000 products; snapshot withheld');
        const data = JSON.parse(
          await retailerPage(`${source.url}/collections/${collection}/products.json?limit=${pageSize}&page=${page}`),
        ) as { products: unknown[] };
        if (!Array.isArray(data.products)) throw new Error('Contract changed: products array missing');
        for (const product of data.products) {
          seen++;
          if (!isProduct(product)) {
            rejected++;
            continue;
          }
          if (ids.has(product.id)) throw new Error('Store repeated a product across pages; snapshot withheld');
          ids.add(product.id);
          const offers = normalizeUs(product, source, now, collection);
          if (!offers.length) held++;
          for (const offer of offers) result.set(offer.id, offer);
        }
        if (data.products.length < pageSize) break;
      }
    }
  } catch (error) {
    // Blocked or unreachable shops keep their last good prices for browsing.
    if (error instanceof RetailerRequestError) throw new StoreUnavailableError(error.message);
    throw error;
  }
  if (seen > 0 && rejected / seen > 0.05)
    throw new Error(`Contract validation failed for ${rejected}/${seen} products; snapshot quarantined`);
  return { offers: [...result.values()], complete: true, rejected, seen, held };
}

// Fresh stock and price for one shoe, just before an email goes out.
export async function verifyUs(offer: Offer, source: Source, now: string): Promise<Offer[]> {
  const link = new URL(offer.url);
  const handle = offer.url.startsWith(`${source.url}/products/`) && link.pathname.split('/').pop();
  if (!handle) throw new Error('Product URL did not pass the allowlist');
  const data = JSON.parse(await retailerPage(`${source.url}/products/${handle}.js`)) as Record<string, any>;
  if (String(data.id) !== offer.product_id || !Array.isArray(data.variants)) throw new Error('Product identity changed');
  const dollars = (n: unknown) => (Number.isSafeInteger(n) && (n as number) > 0 ? ((n as number) / 100).toFixed(2) : null);
  const product = {
    id: data.id,
    title: data.title,
    vendor: data.vendor,
    tags: data.tags,
    product_type: data.type ?? '',
    body_html: data.description ?? '',
    handle: data.handle,
    options: (data.options ?? []).map((o: any, i: number) => (typeof o === 'string' ? { name: o, position: i + 1 } : o)),
    images: (data.images ?? []).map((i: any) => (typeof i === 'string' ? { src: i } : i)),
    variants: data.variants.map((v: any) => ({
      ...v,
      price: dollars(v.price) ?? '',
      compare_at_price: dollars(v.compare_at_price),
    })),
  } as Product;
  // Road or trail comes from the collection, which a single product doesn't name.
  const checked = normalizeUs(product, source, now, offer.fit === 'men' ? 'mens' : offer.fit === 'women' ? 'womens' : '').map((o) => ({ ...o, category: offer.category }));
  if (!checked.length) throw new Error('No verified shoe sizes');
  return checked;
}
