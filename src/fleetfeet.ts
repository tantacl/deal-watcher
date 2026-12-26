import { shoeType } from './shoe-type';
import { matches, type Offer, type Watch } from './types';
import { retailerPage } from './retailer-http';
import { usSize, usWidth } from './us-sizes';
const origin = 'https://www.fleetfeet.com';
export const fleetFeetSeed = `${origin}/sitemap.xml`;
export function fleetFeetLink(value: string) {
  const link = new URL(value, origin);
  if (link.origin !== origin || !/^\/products\/[a-z0-9-]+$/.test(link.pathname)) throw new Error('Unapproved Fleet Feet link');
  return `${origin}${link.pathname}`;
}
const departments = [
  ['women', /\bwomens?\b|women’?'?s/i],
  ['men', /\bmens?\b|men’?'?s/i],
] as const;
// The site map names every shoe the shop has a page for, sold out or not, so
// each new version or edition is found without listing it here. Only pages
// whose name matches a watched model are opened.
export function fleetFeetListing(xml: string, _url: string, watches: Watch[] = []) {
  const links = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1].trim()).filter((l) => /\/products\/[a-z0-9-]+$/.test(l)),
    now = new Date().toISOString(),
    models = watches.filter((w) => w.kind === 'model');
  if (!links.length) throw new Error('Fleet Feet product list missing');
  const products = links.map(fleetFeetLink).filter((url) => {
    const name = url.split('/').pop()!.replaceAll('-', ' '),
      fit = /\b(kids?|youth|boys?|girls?|toddlers?)\b/.test(name) ? 'kids' : (departments.find(([, word]) => word.test(name))?.[0] ?? 'unisex');
    // Only the name is known here; size, color and price are on the page.
    return models.some((w) =>
      matches(
        { ...w, colour: '', min_discount: 0, budget: 1 },
        {
          id: url, source_id: 'fleetfeet', product_id: url, title: name, brand: '', category: w.category, fit, size_system: 'US', size: w.size,
          width: w.width, colour: '', price: 1, reference_price: null, currency: 'USD', image: '', url, available: 1, checked_at: now,
        },
      ),
    );
  });
  return { products: [...new Set(products)], next: null, listed: links.length };
}
interface Colorway {
  sku: string;
  name: string;
  width: string;
  price: number;
  originalPrice: number;
  isShoe?: boolean;
  images?: string[];
  bestPhoto?: string;
  variations: { size: string; stock: unknown[]; shopifyVariantId: string }[];
}
const cents = (dollars: unknown) => {
  const n = Math.round(Number(dollars) * 100);
  return typeof dollars === 'number' && n > 0 && n <= 150000 ? n : null;
};
const words = (s: string) => s.toLowerCase().replace(/(^|[\s/(-])([a-z])/g, (_, gap: string, c: string) => gap + c.toUpperCase());
// One page carries every colorway, each with its own price and sizes in stock.
export function fleetFeetOffers(html: string, url: string, now: string): Offer[] {
  const link = fleetFeetLink(url),
    data = html.match(/window\.productData\s*=\s*(\[[\s\S]*?\]);?\s*(?:\n|<\/script>)/)?.[1],
    product = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)]
      .map((m) => {
        try {
          return JSON.parse(m[1]);
        } catch {
          return null;
        }
      })
      .find((p) => p?.['@type'] === 'Product');
  if (!data || !product?.name || !product.brand?.name) throw new Error('Product details missing');
  if (product.offers?.priceCurrency !== 'USD') throw new Error('Fleet Feet US dollar price not confirmed');
  const colorways = JSON.parse(data) as Colorway[],
    name = String(product.name).replace(/^[^|]*\|\s*/, '').trim(),
    department = String(product.name).includes('|') ? String(product.name).split('|')[0] : '';
  // Unisex shoes say on the page that their sizes are men's.
  const fit = departments.find(([, word]) => word.test(department))?.[0] ?? (/Men(?:'|’|&#0?39;)s sizes are shown/i.test(html) ? 'men' : null);
  if (!fit || /\b(kids|youth)\b/i.test(department)) return [];
  return colorways.flatMap((c) => {
    const price = cents(c.price),
      list = cents(c.originalPrice),
      width = usWidth(String(c.width ?? ''), fit);
    if (!c.sku || price === null || !width || c.isShoe === false || !Array.isArray(c.variations)) return [];
    return c.variations.flatMap((v) => {
      const size = usSize(String(v.size ?? ''))?.plain;
      if (!size || !v.shopifyVariantId) return [];
      return [
        {
          id: `fleetfeet:${v.shopifyVariantId}`,
          source_id: 'fleetfeet',
          product_id: link.split('/').pop()!,
          title: `${name} ${fit === 'men' ? 'Men’s' : 'Women’s'} Shoes`,
          brand: String(product.brand.name).toUpperCase(),
          category: shoeType(name, String(product.brand.name).toUpperCase(), 'fleetfeet'),
          fit,
          size_system: 'US',
          size,
          width,
          colour: words(String(c.name ?? '').replace(/^(?:x-?wide|wide|narrow)\s*--\s*/i, '').replace(/\s+--\s+/g, ': ')),
          price,
          reference_price: list && list > price ? list : null,
          currency: 'USD',
          image: c.bestPhoto || c.images?.[0] || '',
          url: `${link}?sku=${encodeURIComponent(c.sku)}&size=${encodeURIComponent(v.size)}`,
          available: Array.isArray(v.stock) && v.stock.length ? 1 : 0,
          checked_at: now,
        },
      ];
    });
  });
}
export const fleetFeetProduct = async (url: string, now: string) => fleetFeetOffers(await retailerPage(fleetFeetLink(url)), url, now);
