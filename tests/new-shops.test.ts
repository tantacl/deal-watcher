import { afterEach, beforeEach, expect, spyOn, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { fleetFeetListing, fleetFeetOffers } from '../src/fleetfeet';
import { collectMarketplace, ebayOffer, forgetTokens, namesModel, stockxPrice, stockxVariantFor, verifyMarketplace } from '../src/marketplaces';
import { digestEmail } from '../src/email-template';
import { scan } from '../src/scan';
import * as http from '../src/retailer-http';
import { matches, type Env, type Offer, type Watch } from '../src/types';
import { normalizeUs } from '../src/us-shops';
import { sources, type Product } from '../src/sources';
import { memoryDatabase } from './memory-database';
const now = new Date().toISOString();
const watch: Watch = { id: 'w', owner_id: 'local', email: 'me@example.test', kind: 'model', query: 'Asics Superblast 2', category: 'any', fit: 'men', size_system: 'US', size: '11', width: 'standard', colour: '', budget: 13000, min_discount: 0, active: 1, created_at: now, consent_at: now };
const skyward = { ...watch, id: 'x', query: 'Hoka Skyward X -2', budget: 8500 };
async function env(watches: Watch[] = [watch], over: Partial<Env> = {}): Promise<Env> {
  const e: Env = { ...memoryDatabase(), MARKET: 'US', OWNER: 'local', APP_URL: 'http://localhost:3000', EBAY: { id: 'app', secret: 'cert' }, STOCKX: { id: 'c', secret: 's', key: 'k', refresh: 'r' }, STOCKX_GAP: 0, ...over };
  for (const w of watches)
    await e.DB.prepare('INSERT INTO watches(id,owner_id,email,kind,query,category,fit,size_system,size,width,colour,budget,min_discount,active,created_at,consent_at,unsubscribe_token) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,1,?,?,?)').bind(w.id, w.owner_id, w.email, w.kind, w.query, w.category, w.fit, w.size_system, w.size, w.width, w.colour, w.budget, w.min_discount, now, now, w.id).run();
  return e;
}
const calls: URL[] = [];
let reply: (url: URL, init: RequestInit) => unknown;
let fetching: ReturnType<typeof spyOn>;
beforeEach(() => {
  calls.length = 0;
  forgetTokens();
  fetching = spyOn(globalThis, 'fetch').mockImplementation((async (input: string, init: RequestInit) => {
    const url = new URL(input);
    calls.push(url);
    const body = url.pathname.endsWith('/token') ? { access_token: 't', expires_in: 7200 } : reply(url, init);
    return body instanceof Response ? body : Response.json(body);
  }) as unknown as typeof fetch);
});
afterEach(() => fetching.mockRestore());

test('Fleet Feet opens only pages whose name is a watched shoe', () => {
  const xml = ['asics-superblast', 'asics-superblast-2-paris', 'asics-superblast-3', 'mens-hoka-skyward-x', 'mens-hoka-skyward-x-2', 'womens-hoka-skyward-x', 'mens-hoka-skyward-laceless'].map((s) => `<loc>https://www.fleetfeet.com/products/${s}</loc>`).join('') + '<loc>https://www.fleetfeet.com/blog/asics-superblast-2-review</loc>';
  const names = (...w: Watch[]) => fleetFeetListing(xml, '', w).products.map((u) => u.split('/').pop()!);
  expect(names(watch)).toEqual(['asics-superblast-2-paris']);
  expect(names(skyward)).toEqual(['mens-hoka-skyward-x']);
  expect(names({ ...skyward, query: 'Hoka Skyward X 2' })).toEqual(['mens-hoka-skyward-x-2']);
  expect(names({ ...skyward, fit: 'women' })).toEqual(['womens-hoka-skyward-x']);
  expect(names({ ...watch, kind: 'brand', query: 'Asics' })).toEqual([]);
  expect(() => fleetFeetListing('<html>', '', [watch])).toThrow('missing');
});
test('Fleet Feet reads every colorway with its own sizes and stock', () => {
  const html = readFileSync('fixtures/fleetfeet-product.html', 'utf8'),
    offers = fleetFeetOffers(html, 'https://www.fleetfeet.com/products/asics-superblast-3', now);
  expect(new Set(offers.map((o) => o.colour))).toEqual(new Set(['Iyokan Orange / Blue Moon', 'White / Black', '50th Anniversary Edition: White / Prussian Blue']));
  expect(offers.filter((o) => o.size === '11').map((o) => o.available)).toEqual([1, 0, 1]);
  expect(offers[0]).toMatchObject({ title: 'ASICS Superblast 3 Men’s Shoes', brand: 'ASICS', fit: 'men', size_system: 'US', width: 'standard', price: 21000, reference_price: null, currency: 'USD' });
  expect(offers.every((o) => matches({ ...watch, query: 'Asics Superblast 3', size: o.size, budget: 21000 }, { ...o, available: 1 }))).toBe(true);
  expect(() => fleetFeetOffers(html.replace('"USD"', '"MXN"'), 'https://www.fleetfeet.com/products/asics-superblast-3', now)).toThrow('dollar');
  expect(() => fleetFeetOffers(html, 'https://example.com/products/x', now)).toThrow('Unapproved');
});
test('a unisex shoe with plain sizes counts as men’s only in a men’s section', () => {
  const product = { id: 1, title: 'ASICS Unisex Superblast 3', vendor: 'ASICS', tags: [], product_type: '', handle: 'x', images: [], options: [{ name: 'Color', position: 1 }, { name: 'Size', position: 2 }], variants: [{ id: 2, price: '209.95', compare_at_price: null, available: true, option1: 'White', option2: '11', option3: null }] } as Product,
    shop = sources.find((s) => s.id === 'portland')!;
  expect(normalizeUs(product, shop, now, 'all-mens-shoes').map((o) => `${o.fit} ${o.size}`)).toEqual(['men 11']);
  expect(normalizeUs(product, shop, now, 'asics')).toEqual([]);
});
test('seller titles must name the exact model', () => {
  expect(namesModel("ASICS Superblast 2 Men's Running Size 11 1013A142-100", 'Asics Superblast 2')).toBe(true);
  expect(namesModel('Asics SUPERBLAST2 White', 'Asics Superblast 2')).toBe(true);
  expect(namesModel('ASICS Superblast 3 lot of 2', 'Asics Superblast 2')).toBe(false);
  expect(namesModel('ASICS Superblast 25', 'Asics Superblast 2')).toBe(false);
  expect(namesModel('Superblast 2 style shoe', 'Asics Superblast 2')).toBe(false);
  expect(namesModel("HOKA ONE ONE Skyward X Men's 11", 'Hoka Skyward X', ['2'])).toBe(true);
  expect(namesModel('Hoka Skyward X 2 Grout', 'Hoka Skyward X', ['2'])).toBe(false);
  expect(namesModel('Hoka Skyward X-2', 'Hoka Skyward X', ['2'])).toBe(false);
});
const item = (over: object = {}, aspects: Record<string, string> = {}) => ({
  itemId: 'v1|1|0', title: 'ASICS Superblast 2 White Cool Grey', price: { value: '119.99', currency: 'USD' }, conditionId: '1000', buyingOptions: ['FIXED_PRICE', 'BEST_OFFER'],
  qualifiedPrograms: ['AUTHENTICITY_GUARANTEE'], itemWebUrl: 'https://www.ebay.com/itm/1', estimatedAvailabilities: [{ estimatedAvailabilityStatus: 'IN_STOCK' }],
  localizedAspects: Object.entries({ 'US Shoe Size': '11', Department: 'Men', Brand: 'ASICS', Color: 'White', 'Shoe Width': 'Medium (D, M)', ...aspects }).map(([name, value]) => ({ name, value })), ...over,
});
test('eBay accepts only new, Buy It Now, Authenticity Guarantee listings in the size', () => {
  const read = (i: any) => ebayOffer(i, 'Asics Superblast 2', [], now);
  expect(read(item())).toMatchObject({ price: 11999, size: '11', width: 'standard', fit: 'men', colour: 'White', available: 1, title: 'Asics Superblast 2 Men’s Shoes' });
  expect(matches(watch, read(item())!)).toBe(true);
  for (const bad of [
    item({ conditionId: '1500' }), item({ conditionId: '3000' }), item({ conditionId: undefined }),
    item({ buyingOptions: ['AUCTION'] }), item({ qualifiedPrograms: [] }), item({ qualifiedPrograms: undefined }),
    item({ price: { value: '119.99', currency: 'GBP' } }), item({ title: 'ASICS Superblast 3' }), item({ itemWebUrl: 'https://evil.example/itm/1' }),
    item({ localizedAspects: [] }), item({}, { 'Shoe Width': 'Mystery' }), item({}, { Department: 'Boys' }),
  ]) expect(read(bad)).toBeNull();
  expect(read(item({}, { 'US Shoe Size': '10' }))!.size).toBe('10');
  expect(read(item({}, { Department: 'Women' }))!.fit).toBe('women');
  expect(read(item({ estimatedAvailabilities: [{ estimatedAvailabilityStatus: 'OUT_OF_STOCK' }] }))!.available).toBe(0);
  expect(read(item({ itemEndDate: '2020-01-01T00:00:00Z' }))!.available).toBe(0);
});
test('eBay search asks for the right listings and opens multi-size ones', async () => {
  const e = await env();
  reply = (url) => {
    if (url.pathname.endsWith('/search')) return { itemSummaries: [item(), item({ itemId: 'v1|2|0', title: 'ASICS Superblast 3' }), item({ itemId: 'v1|3|9', itemGroupHref: 'https://api.ebay.com/buy/browse/v1/item/get_items_by_item_group?item_group_id=3' })] };
    if (url.pathname.endsWith('/get_items_by_item_group')) return { items: [item({ itemId: 'v1|3|10' }, { 'US Shoe Size': '10' }), item({ itemId: 'v1|3|11' }), item({ itemId: 'v1|3|12', price: { value: '200', currency: 'USD' } })] };
    return item({ itemId: decodeURIComponent(url.pathname.split('/').pop()!) }, { Color: 'Black' });
  };
  const { offers, complete } = await collectMarketplace(e, { id: 'ebay', name: 'eBay' }, now);
  expect(offers.map((o) => o.id).sort()).toEqual(['ebay:v1|1|0', 'ebay:v1|3|11']);
  expect(complete).toBe(true);
  const search = calls.find((u) => u.pathname.endsWith('/search'))!.searchParams;
  for (const part of ['buyingOptions:{FIXED_PRICE}', 'conditionIds:{1000}', 'qualifiedPrograms:{AUTHENTICITY_GUARANTEE}', 'deliveryCountry:US', 'price:[..130.00]', 'priceCurrency:USD']) expect(search.get('filter')).toContain(part);
  expect(calls.every((u) => u.hostname === 'api.ebay.com')).toBe(true);
  // The listing ends before the email goes out.
  reply = () => new Response('', { status: 404 });
  await expect(verifyMarketplace(e, offers[0], now)).rejects.toThrow('ended');
});
const pair = (n: string, title: string, gender = 'men') => ({ productId: n, urlKey: `asics-${n}`, title, brand: 'ASICS', productAttributes: { gender, colorway: `Color ${n}` } });
test('StockX reads every colorway across pages and leaves out seller-shipped pairs', async () => {
  const e = await env();
  reply = (url, init) => {
    expect((init.headers as Record<string, string>)['x-api-key']).toBe('k');
    if (url.pathname.endsWith('/search')) return url.searchParams.get('pageNumber') === '1' ? { hasNextPage: true, products: [pair('a', 'ASICS Superblast 2 White'), pair('b', 'ASICS Superblast 3 White'), pair('k', 'ASICS Superblast 2 GS', 'child')] } : { hasNextPage: false, products: [pair('c', 'ASICS Superblast 2 Black'), pair('d', 'ASICS Superblast 2 Paris', 'unisex')] };
    if (url.pathname.endsWith('/variants')) return [{ variantId: 'w11', sizeChart: { defaultConversion: { size: '11', type: 'us w' } } }, { variantId: `${url.pathname.split('/')[4]}11`, sizeChart: { defaultConversion: { size: '11', type: 'us m' } } }];
    return { currencyCode: 'USD', lowestAskAmount: '90', standardMarketData: { lowestAsk: url.pathname.includes('/c/') ? null : '128' }, flexMarketData: { lowestAsk: null } };
  };
  const { offers } = await collectMarketplace(e, { id: 'stockx', name: 'StockX' }, now);
  expect(offers.map((o) => [o.colour, o.price, o.size])).toEqual([['Color a', 12800, '11'], ['Color d', 12800, '11']]);
  expect(offers.every((o) => matches(watch, o))).toBe(true);
  const first = calls.filter((u) => u.pathname.endsWith('/variants')).length;
  await collectMarketplace(e, { id: 'stockx', name: 'StockX' }, now);
  expect(calls.filter((u) => u.pathname.endsWith('/variants')).length).toBe(first);
  expect((await verifyMarketplace(e, offers[0], now))[0]).toMatchObject({ id: offers[0].id, price: 12800, available: 1 });
  reply = () => ({ currencyCode: 'USD', standardMarketData: { lowestAsk: null }, flexMarketData: { lowestAsk: null } });
  expect((await verifyMarketplace(e, offers[0], now))[0].available).toBe(0);
});
test('StockX prices and sizes are never guessed', () => {
  expect(stockxPrice({ currencyCode: 'USD', lowestAskAmount: '100', flexLowestAskAmount: '95' })).toBe(9500);
  expect(stockxPrice({ currencyCode: 'MXN', lowestAskAmount: '100' })).toBeNull();
  expect(stockxPrice({ currencyCode: 'USD', lowestAskAmount: null })).toBeNull();
  const v = (size: string, type: string) => [{ variantId: 'v', sizeChart: { availableConversions: [{ size, type }] } }];
  expect(stockxVariantFor(v('US M 11', 'us m'), '11', 'men')?.variantId).toBe('v');
  expect(stockxVariantFor(v('11.5', 'us m'), '11', 'men')).toBeUndefined();
  expect(stockxVariantFor(v('11', 'uk'), '11', 'men')).toBeUndefined();
});
test('a full check skips unconnected marketplaces and keeps no old marketplace prices', async () => {
  const pages = spyOn(http, 'retailerPage').mockImplementation(async () => { throw new http.RetailerRequestError('Retailer HTTP 503', true); });
  try {
    const off = await env([watch], { EBAY: undefined, STOCKX: undefined });
    expect((await scan(off)).reports!.map((r) => r.source)).not.toContain('eBay');
    expect(calls).toEqual([]);
    const e = await env([watch], { STOCKX: undefined });
    let price = '119.99';
    reply = (url) => (url.pathname.endsWith('/search') ? { itemSummaries: [item()] } : item({ price: { value: price, currency: 'USD' } }));
    expect((await scan(e)).reports!.find((r) => r.source === 'eBay')).toMatchObject({ status: 'complete', products: 1 });
    price = '109.99';
    await e.DB.prepare("UPDATE scan_runs SET completed_at='2020-01-01T00:00:00Z',status='complete'").run();
    await scan(e);
    const kept = (await e.DB.prepare("SELECT price FROM offer_snapshots WHERE source_id='ebay'").all<{ price: number }>()).results;
    expect(kept).toEqual([{ price: 10999 }]);
  } finally { pages.mockRestore(); }
});
test('a US check leaves out women’s shoes', async () => {
  const pages = spyOn(http, 'retailerPage').mockImplementation(async () => { throw new http.RetailerRequestError('Retailer HTTP 503', true); });
  try {
    const e = await env([watch], { STOCKX: undefined }), listings: Record<string, string> = { m: 'Men', w: 'Women' };
    reply = (url) => (url.pathname.endsWith('/search') ? { itemSummaries: Object.keys(listings).map((id) => item({ itemId: id })) } : item({ itemId: url.pathname.split('/').pop()! }, { Department: listings[url.pathname.split('/').pop()!] }));
    expect((await collectMarketplace(e, { id: 'ebay', name: 'eBay' }, now)).offers.map((o) => o.fit).sort()).toEqual(['men', 'women']);
    await scan(e);
    const kept = (await e.DB.prepare("SELECT fit FROM offer_snapshots WHERE source_id='ebay' ORDER BY fit").all<{ fit: string }>()).results;
    expect(kept.map((o) => o.fit)).toEqual(['men']);
  } finally { pages.mockRestore(); }
});
test('a refused key is reported, not retried as an empty shop', async () => {
  const e = await env();
  fetching.mockImplementation((async () => new Response('', { status: 401 })) as unknown as typeof fetch);
  await expect(collectMarketplace(e, { id: 'ebay', name: 'eBay' }, now)).rejects.toThrow('Connect eBay again');
  fetching.mockImplementation((async (u: string) => (u.includes('token') ? Response.json({ access_token: 't' }) : new Response('', { status: 429 }))) as unknown as typeof fetch);
  await expect(collectMarketplace(e, { id: 'stockx', name: 'StockX' }, now)).rejects.toThrow('paused: HTTP 429');
});
test('the email names the color and lists the other matching colors once', () => {
  const o = (id: string, colour: string, price = 12000): Offer => ({ id, source_id: 'fleetfeet', product_id: 'p', title: 'ASICS Superblast 2 Men’s Shoes', brand: 'ASICS', category: 'daily', fit: 'men', size_system: 'US', size: '11', width: 'standard', colour, price, reference_price: 20000, currency: 'USD', image: '', url: `https://www.fleetfeet.com/products/a?sku=${id}`, available: 1, checked_at: now });
  const { html, text } = digestEmail([o('1', 'White')], 'http://localhost:3000', '', false, true, [o('2', 'Black', 12500), o('3', 'black', 12600), o('4', 'White', 12100), o('5', '<b>Teal</b>')]);
  expect(html).toContain('Fleet Feet · White');
  expect(html).toContain('Black, $125 at Fleet Feet');
  expect(html).not.toContain('$126');
  expect(html).not.toContain('<b>Teal');
  expect(text).toContain('Also Black, $125, Fleet Feet: https://www.fleetfeet.com/products/a?sku=2');
  expect(digestEmail([o('1', 'White')], 'http://localhost:3000', '', false, true).html).not.toContain('Other colors');
});
