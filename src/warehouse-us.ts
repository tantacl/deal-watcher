import { shoeType } from './shoe-type';
import { matches, type Offer, type Watch } from './types';
import { retailerPage } from './retailer-http';
import { usSize, usWidth } from './us-sizes';
const origin = 'https://www.runningwarehouse.com';
const decode = (s: string) =>
  s.replace(/&(amp|apos|quot|lt|gt|#0?39);/g, (_, n: string) => ({ amp: '&', apos: "'", quot: '"', lt: '<', gt: '>' })[n] ?? "'");
const attr = (tag: string, name: string) => decode(tag.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1] ?? '').trim();
const text = (html: string) => decode(html.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
function cents(value: string) {
  if (!/^\d+\.\d{2}$/.test(value)) return null;
  const n = Math.round(Number(value) * 100);
  return n > 0 && n <= 150000 ? n : null;
}
export function warehouseUsLink(value: string) {
  const link = new URL(decode(value).trim(), origin);
  if (link.origin !== origin || link.search || link.hash || !/^\/[^/]+\/descpage-[A-Za-z0-9-]+\.html$/.test(link.pathname))
    throw new Error('Unapproved Running Warehouse link');
  return link.href;
}
// The shop refuses clients that open its whole sale (about 800 shoes), so one
// check opens at most this many, and only shoes someone is watching.
export const productsPerCheck = 24;
// A sale page names and prices every shoe. Sizes appear only on the shoe's own
// page, so everything except size and width is settled here first.
export function warehouseUsListing(html: string, _url: string, watches: Watch[] = []) {
  const now = new Date().toISOString(),
    cards = html.split(/(?=<div class="cattable-wrap-cell gtm_impression")/).filter((c) => c.startsWith('<div class="cattable-wrap-cell gtm_impression"')),
    wanted = new Map<string, number>();
  let listed = 0;
  for (const card of cards) {
    const tag = card.match(/^<div[^>]*>/)?.[0] ?? '',
      name = attr(tag, 'data-gtm_impression_name'),
      price = cents(attr(tag, 'data-gtm_impression_price')),
      href = card.match(/href="\s*([^"?#]*\/descpage-[A-Za-z0-9-]+\.html)\s*"/)?.[1];
    if (!name || price === null || !href) continue;
    listed++;
    const url = warehouseUsLink(href),
      list = cents(card.match(/is-crossout">\s*\$([\d.]+)/)?.[1] ?? ''),
      department = `${attr(tag, 'data-gtm_impression_category')} ${name}`,
      shoe: Offer = {
        id: url, source_id: 'rwus', product_id: attr(tag, 'data-code'), title: name,
        brand: attr(tag, 'data-gtm_impression_brand').toUpperCase(), category: 'unknown',
        fit: /\bkid|junior|youth/i.test(department) ? 'kids' : /\bunisex/i.test(department) ? 'unisex' : /\bwomen/i.test(department) ? 'women' : /\bmen/i.test(department) ? 'men' : 'unknown',
        size_system: 'US', size: '', colour: '', price, reference_price: list && list > price ? list : null,
        currency: 'USD', image: '', url, available: 1, checked_at: now,
      };
    if (watches.some((w) => matches({ ...w, colour: '' }, { ...shoe, size: w.size, width: w.width, category: w.category })))
      wanted.set(url, price);
  }
  if (!listed) throw new Error('Running Warehouse sale list missing');
  return {
    products: [...wanted].sort((x, y) => x[1] - y[1]).map(([url]) => url),
    next: null,
    listed,
    fingerprint: cards.map((c) => attr(c.slice(0, 600), 'data-code')).sort().join('\n'),
  };
}
// Each size and width is its own row with stock, list price and sale price.
export function warehouseUsOffers(html: string, url: string, now: string): Offer[] {
  const link = warehouseUsLink(url),
    identity = html.match(/<div[^>]*class="[^"]*gtm_detail[^>]*>/)?.[0] ?? '',
    product = attr(identity, 'data-gtm_detail_id'),
    brand = attr(identity, 'data-gtm_detail_brand').toUpperCase(),
    department = `${attr(identity, 'data-gtm_detail_category')} ${attr(identity, 'data-gtm_detail_name')}`,
    model = text(html.match(/<h1[^>]*itemprop="name"[^>]*>([\s\S]*?)<\/h1>/)?.[1] ?? ''),
    imageTag = html.match(/<img[^>]*itemprop="image"[^>]*>/)?.[0] ?? '';
  const fit = /\bkid|junior|youth/i.test(department)
    ? 'kids'
    : /\bunisex/i.test(department)
      ? 'unisex'
      : /\bwomen/i.test(department)
        ? 'women'
        : /\bmen/i.test(department)
          ? 'men'
          : 'unknown';
  if (!product || !brand || !model || fit === 'unknown') throw new Error('Product identity missing');
  const rows = [...html.matchAll(/<tr\b[^>]*class="[^"]*\bjs-ordering-subproduct\b[^>]*>[\s\S]*?<\/tr>/g)].map((m) => m[0]),
    offers: Offer[] = [];
  for (const row of rows) {
    const opening = row.match(/<tr[^>]*>/)![0],
      variant = attr(opening, 'data-code'),
      style = (name: string) => {
        const item = row.match(new RegExp(`<li[^>]*data-styleabbrev="${name}"[^>]*>([\\s\\S]*?)</li>`, 'i'))?.[1] ?? '';
        return {
          label: text(item.match(/js-ordering-style-name[^>]*>([\s\S]*?)<\/strong>/)?.[1] ?? ''),
          value: text(item.match(/js-ordering-style-item-name[^>]*>([\s\S]*?)<\/span>/)?.[1] ?? ''),
        };
      },
      sizeStyle = style('SIZE'),
      size = usSize(sizeStyle.value),
      price = cents(row.match(/itemprop="price" content="([\d.]+)"/)?.[1] ?? ''),
      list = cents(attr(opening, 'data-list-price'));
    if (!variant || !size || price === null || !/\bUS\b/.test(sizeStyle.label)) continue;
    if (!/itemprop="priceCurrency" content="USD"/.test(row)) throw new Error('Running Warehouse US dollar price not confirmed');
    const available = /^[1-9]\d*\+?$/.test(text(row.match(/js-ordering-available[^>]*>([\s\S]*?)<\/span>/)?.[1] ?? ''));
    const entries = size.plain
      ? fit === 'unisex'
        ? []
        : [{ fit, size: size.plain, suffix: '' }]
      : [
          ...(fit === 'women' ? [] : [{ fit: 'men', size: size.men!, suffix: ':m' }]),
          ...(fit === 'men' ? [] : [{ fit: 'women', size: size.women!, suffix: ':w' }]),
        ];
    for (const entry of entries) {
      const width = usWidth(style('Width').value, entry.fit);
      if (!width) continue;
      offers.push({
        id: `rwus:${variant}${entry.suffix}`,
        source_id: 'rwus',
        product_id: product,
        title: `${model} ${entry.fit === 'women' ? 'Women’s' : entry.fit === 'men' ? 'Men’s' : 'Kids’'} Shoes`,
        brand,
        category: shoeType(model, brand, 'rwus'),
        fit: entry.fit,
        size_system: 'US',
        size: entry.size,
        width,
        colour: attr(imageTag, 'alt').split('\\').slice(2).join(' ').trim(),
        price,
        reference_price: list && list > price ? list : null,
        currency: 'USD',
        image: attr(imageTag, 'src'),
        url: link,
        available: available ? 1 : 0,
        checked_at: now,
      });
    }
  }
  if (rows.length && !offers.length) throw new Error('No supported US size rows');
  return offers;
}
export const warehouseUsProduct = async (url: string, now: string) =>
  warehouseUsOffers(await retailerPage(warehouseUsLink(url)), url, now);
