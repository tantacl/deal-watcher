import { describe, expect, spyOn, test } from 'bun:test';
import { gzipSync } from 'node:zlib';
import { colorway } from '../src/colorway';
import { alertIssue } from '../src/alert-issue';
import { sources, type Product } from '../src/sources';
import { pack, urlFor } from '../src/saved';
import { feedStores, pageStores } from '../src/store-list';
import { anyPrice, type Offer, type Watch } from '../src/types';
import { chains, collectPages, fitWord, foundPage, sizesOf, toOffers, verifyPage } from '../src/us-pages';
import { normalizeUs } from '../src/us-shops';
const now = new Date().toISOString(), store = (id: string) => sources.find((s) => s.id === id)!;
const product = (title: string, over: Partial<Product> = {}): Product => ({
  id: 1, title, vendor: 'Nike', tags: [], product_type: 'Shoes', handle: 'shoe', options: [{ name: 'Size', position: 1 }], images: [{ src: 'https://cdn.shopify.com/a.jpg' }],
  variants: [{ id: 10, price: '80.00', compare_at_price: '100.00', available: true, option1: '11', option2: null, option3: null }], ...over,
});
const one = (id: string, p: Product, section = 'mens-shoes') => normalizeUs(p, store(id), now, section)[0];
const watch: Watch = { id: 'w', owner_id: 'o', email: 'a@example.test', kind: 'model', query: 'Superblast 3', category: 'any', fit: 'men', size_system: 'US', size: '11', width: 'standard', colour: '', budget: anyPrice, min_discount: 0, active: 1, created_at: now, consent_at: now };
const next = (data: unknown) => `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify(data)}</script>`;
const ld = (data: unknown) => `<script type="application/ld+json">${JSON.stringify(data)}</script>`;
const pushed = (text: string) => `<script>self.__next_f.push([1,${JSON.stringify(text)}])</script>`;
const nikeUrl = 'https://www.nike.com/t/superblast-3-mens-shoes-AbCd1234';
const nikePage = (over = {}) => next({ props: { pageProps: { productGroups: [{ products: { 'X-1': {
  productType: 'FOOTWEAR', styleColor: 'X-1', genders: ['MEN'], brands: ['Nike'], colorDescription: 'Black/White', statusModifier: 'BUYABLE_BUY', prices: { currency: 'USD', currentPrice: 82.97, initialPrice: 110 },
  productInfo: { title: 'Nike Superblast 3', fullTitle: 'Nike Superblast 3 Men\'s Shoes' }, contentImages: [], pdpUrl: { url: `${nikeUrl}/X-1` }, sizes: [{ label: '11', localizedLabel: 'M 11 / W 12.5', status: 'ACTIVE' }], ...over } } }] } } });

describe('stores with a feed', () => {
  test('find the color wherever each store writes it', () => {
    const read = (id: string, p: Product) => { const o = one(id, p); return [o.title, colorway(o.colour)]; };
    expect(read('shoepalace', product('Air Max 90 Mens Running Shoes (Black/Challenge Red)'))).toEqual(['Air Max 90 Mens Running Shoes', 'Black/Challenge Red']);
    expect(read('sneakerpolitics', product("Air Jordan 8 Retro 'Knicks' - Black/Safety Orange"))).toEqual(["Air Jordan 8 Retro 'Knicks'", 'Black/Safety Orange']);
    expect(read('oneness', product('Asics Gel-NYC in Cream / Alabaster'))).toEqual(['Asics Gel-NYC', 'Cream/Alabaster']);
    expect(read('kswiss', product('06613-039-XW | HYPERCOURT EXPRESS 2 | BLACK/WHITE/HIGH-RISE'))).toEqual(['HYPERCOURT EXPRESS 2 Extra Wide', 'Black/White/High-Rise']);
    expect(read('dtlr', product('Nike Air More Uptempo', { tags: ['colordescription_Black', 'gender_Men'] }))).toEqual(['Nike Air More Uptempo', 'Black']);
    expect(read('shoebacca', product('Suede Sneakers', { tags: 'Mens, SAPG::PUMA01 ~ Color::Off White' }))).toEqual(['Suede Sneakers', 'Off White']);
  });
  test('or in its link, tags or description', () => {
    expect(one('sperry', product('Billfish™ 3-Eye Boat Shoe', { handle: 'billfish-3-eye-boat-shoe-dark-brown' })).colour).toBe('Dark Brown');
    expect(one('sperry', product('Bahama', { handle: 'something-else' })).colour).toBe('');
    expect(colorway(one('socialstatus', product('Adistar', { tags: ['mens', 'maincolor-brown/yellow'] })).colour)).toBe('Brown/Yellow');
    const described = (body_html: string) => one('extrabutter', product('XT-Whisper', { body_html })).colour;
    expect([described('<p>Brown Shoes</p><p>Light.</p>'), described('<p>The best Running Shoes</p>'), described('')]).toEqual(['Brown', '', '']);
  });
  test('size links are saved short and read back whole', () => {
    const g = { url: 'https://a.test/products/x?variant=10', sizeUrls: { '9': 'https://a.test/products/x?variant=9', '12': 'https://b.test/y' } };
    expect(pack(g).sizeUrls).toEqual({ '9': '9', '12': 'https://b.test/y' });
    expect(['9', '11', '12'].map((s) => urlFor(pack(g), s))).toEqual([g.sizeUrls['9'], g.url, 'https://b.test/y']);
    expect(urlFor(g, '9')).toBe(g.sizeUrls['9']);
  });
  test('a brand reads the same at every store', () => {
    expect(['Jordan Brand', 'JORDAN', 'SteveMadden', 'KSWISS-US'].map((vendor) => one('dtlr', product('Shoe', { vendor })).brand)).toEqual(['JORDAN', 'JORDAN', 'STEVE MADDEN', 'K-SWISS']);
  });
  test('keep boots and sandals, but not kids’ shoes, women’s sizes or socks', () => {
    expect(one('reebok', product('Premium 6-Inch Boot')).category).toBe('boots');
    expect(one('reebok', product('Benassi Slide')).category).toBe('sandals');
    for (const title of ['Kobe VI GS', 'Air Max Big Kids', 'Dunk Low (PS)', 'Crew Socks']) expect(normalizeUs(product(title), store('reebok'), now, 'mens-shoes').filter((o) => o.fit !== 'kids')).toEqual([]);
    expect(one('reebok', product('WMNS Dunk Low')).fit).toBe('women');
    // A section for everyone needs the shoe itself to say who it's for.
    expect(normalizeUs(product('Kobe 6'), store('amamaniere'), now, 'footwear')).toEqual([]);
    expect(normalizeUs(product('Kobe 6', { tags: ['mens'] }), store('amamaniere'), now, 'footwear')).toHaveLength(1);
  });
});

describe('stores read page by page', () => {
  test('every store has a reader and a secure address', () => {
    expect(pageStores.map((s) => s.id).sort()).toEqual(Object.keys(chains).sort());
    for (const s of [...feedStores, ...pageStores]) expect(new URL(s.url).origin).toBe(s.url);
    expect(new Set(sources.map((s) => s.id)).size).toBe(sources.length);
  });
  test('page addresses give the name and department, and nothing else is opened', () => {
    expect(foundPage('footlocker', 'https://www.footlocker.com/product/model/hoka-clifton-11-mens/474166.html')).toMatchObject({ name: 'hoka clifton 11 mens', fit: 'men' });
    expect(foundPage('nike', nikeUrl)).toMatchObject({ name: 'Nike superblast 3 mens shoes', fit: 'men', shoe: true });
    expect(foundPage('zappos', 'https://www.zappos.com/p/hoka-kids-clifton-10-big-kid/product/1')?.fit).toBe('kids');
    for (const url of ['https://evil.example/t/a-mens-shoes-AbCd1234', 'https://www.nike.com/member/inbox', `${nikeUrl}?x=1`, 'not a url']) expect(foundPage('nike', url)).toBeNull();
    expect([fitWord("Women's Dunk"), fitWord('mens'), fitWord('Classic Clog'), fitWord('Boys Grade School'), fitWord('UA Lockdown 8 Pre-School Basketball Shoes')]).toEqual(['women', 'men', 'unisex', 'kids', 'kids']);
  });
  test('size labels', () => {
    expect(sizesOf('07.5', 'men')).toEqual([['men', '7.5']]);
    expect(sizesOf('Mens 11', 'men')).toEqual([['men', '11']]);
    expect(sizesOf('W 5 / M 3.5', 'women')).toEqual([['women', '5']]);
    expect(sizesOf('M10W12', 'unisex')).toEqual([['men', '10'], ['women', '12']]);
    expect(sizesOf('W7', 'unisex')).toEqual([['women', '7']]);
    for (const [raw, fit] of [['W7', 'men'], ['5-5.5', 'men'], ['XL', 'men'], ['', 'men']]) expect(sizesOf(raw, fit)).toEqual([]);
  });
  test('Nike: price, list price, color; a sold-out color is not in stock', () => {
    const read = (over = {}) => toOffers(store('nike'), nikeUrl, chains.nike.read(nikePage(over), nikeUrl), now);
    expect(read()).toMatchObject([{ brand: 'NIKE', fit: 'men', size: '11', colour: 'Black/White', price: 8297, reference_price: 11000, currency: 'USD', available: 1, url: `${nikeUrl}/X-1` }]);
    expect(read({ statusModifier: 'OUT_OF_STOCK' })[0].available).toBe(0);
    expect(() => read({ prices: { currency: 'MXN', currentPrice: 1500, initialPrice: 1500 } })).toThrow('US dollar');
    expect(alertIssue(read(), [], 'https://example.test', 'me')).toContain('which sizes are left');
  });
  test('Foot Locker: every color has its own price, stock and link', () => {
    const url = 'https://www.footlocker.com/product/model/hoka-clifton-11-mens/474166.html', v = (sku: string, color: string, sale: number, stock: boolean) => ({ active: true, sku, color, size: '11.0', description: '', price: { listPrice: 155, salePrice: sale }, inventory: { inventoryAvailable: stock, inventoryAvailableForShip: stock } });
    const html = `<script>window.footlocker = { STATE_FROM_SERVER: ${JSON.stringify({ note: 'a } brace', api: { productDetails: { getDetails: { data: { model: { name: "HOKA Clifton 11 - Men's", brand: 'HOKA', genders: ["Men's"], productHierarchy: { productTypes: ['Shoes'] } }, styleVariants: [v('A1', 'Black/Black', 155, true), v('B2', 'White/Blue', 99.99, false)] } } } } })} };</script>"priceCurrency":"USD"`;
    expect(toOffers(store('footlocker'), url, chains.footlocker.read(html, url), now)).toMatchObject([
      { title: 'HOKA Clifton 11', size: '11', colour: 'Black/Black', price: 15500, reference_price: null, available: 1, url: 'https://www.footlocker.com/product/hoka-clifton-11-mens/A1.html' },
      { colour: 'White/Blue', price: 9999, reference_price: 15500, available: 0 },
    ]);
  });
  test('Zappos: stock for each size and width', () => {
    const url = 'https://www.zappos.com/p/mens-hoka-clifton-10/product/55', stock = (width: string, onHand: string) => ({ airplaneSizing: { gender: 'mens', ageGroup: 'adult' }, isOutOfStock: onHand === '0', onHand, originalPrice: '$155.00', price: '$$1,124.95'.replace('1,', ''), sizes: { US: '11' }, stockId: `s${width}`, width });
    const html = ld({ '@type': 'Product', name: 'Clifton 10', brand: { name: 'Hoka' }, category: 'sneakers', offers: { priceCurrency: 'USD' } }) + pushed(`{"allColorVariants":${JSON.stringify({ 3: { colorName: 'Black/White', allStockItems: [stock('D - Medium', '2'), stock('EE - Wide', '0')] } })},"availableColors":[{"colorId":"3","imageUrl":"https://m.media-amazon.com/a.jpg"}]}`);
    expect(toOffers(store('zappos'), url, chains.zappos.read(html, url), now)).toMatchObject([{ width: 'standard', price: 12495, reference_price: 15500, available: 1, brand: 'HOKA', url: 'https://www.zappos.com/product/55/color/3' }, { width: 'wide', available: 0 }]);
  });
  test('Hibbett and Journeys: sizes that are gone are marked gone', () => {
    const hib = 'https://www.hibbett.com/nike-dunk-low-mens-shoe/00B6X.html', html = ld({ '@type': 'Product', name: 'Nike Dunk Low "Slate Blue" Men\'s Shoe', sku: '00B6X', brand: { name: 'Nike' }, offers: { price: '90.00', priceCurrency: 'USD' } }) + '<ul><li class="selectable size"><a data-thumb="{&quot;title&quot;:&quot;11&quot;}">11</a></li><li class="unselectable size"><a><span class="visually-hidden">size 12 is not available</span><span>12</span></a></li></ul>';
    expect(toOffers(store('hibbett'), hib, chains.hibbett.read(html, hib), now).map((o) => [o.title, o.colour, o.size, o.available])).toEqual([["Nike Dunk Low Men's Shoe", 'Slate Blue', '11', 1], ["Nike Dunk Low Men's Shoe", 'Slate Blue', '12', 0]]);
    const jou = 'https://www.journeys.com/product/mens-puma-suede-362350', sku = (size: string, n: number) => ({ OID: size, SKU: `1/${size}/M`, Status: 1, Deleted: 0, Price: 89.98, ListPrice: 109.99, Color: 'Black/Gum', QuantityInStock: n, Size1: `Mens ${size}` });
    const page = ld({ '@type': 'ProductGroup', name: 'Mens PUMA Suede - Black / Gum', brand: { name: 'PUMA' }, hasVariant: [{ offers: { priceCurrency: 'USD' } }] }) + `<script>{"SKUs":${JSON.stringify([sku('11', 3), sku('12', 0)])}}</script>`;
    expect(toOffers(store('journeys'), jou, chains.journeys.read(page, jou), now).map((o) => [o.title, o.size, o.price, o.reference_price, o.available])).toEqual([['Mens PUMA Suede', '11', 8998, 10999, 1], ['Mens PUMA Suede', '12', 8998, 10999, 0]]);
  });
  test('opens only watched shoes, reads compressed site maps and checks again before an alert', async () => {
    const opened: string[] = [], zap = 'https://www.zappos.com', map = (urls: string[]) => `<urlset>${urls.map((u) => `<url><loc>${u}</loc></url>`).join('')}</urlset>`;
    let width = 'D - Medium', answer = 200;
    const shoePage = () => ld({ '@type': 'Product', name: 'Superblast 3', brand: { name: 'ASICS' }, category: 'sneakers', offers: { priceCurrency: 'USD' } }) + pushed(`{"allColorVariants":${JSON.stringify({ 1: { colorName: 'Black', allStockItems: [{ airplaneSizing: { gender: 'mens', ageGroup: 'adult' }, isOutOfStock: false, onHand: '4', originalPrice: '$200.00', price: '$150.00', sizes: { US: '11' }, stockId: '9', width }] } })},"availableColors":[]}`);
    const mock = spyOn(Bun, 'spawn').mockImplementation(((args: string[]) => {
      const url = args.at(-1)!; opened.push(url.replace(zap, ''));
      const body = url.endsWith('/robots.txt') ? 'User-agent: *\nDisallow: /cart$' : url.endsWith('product_index.xml') ? map([`${zap}/sitemap/product/pdp-sitemap-1-1.xml.gz`, 'https://evil.example/sitemap/product/pdp-sitemap-2-1.xml.gz']) : url.endsWith('.gz') ? gzipSync(map([`${zap}/p/mens-asics-superblast-3/product/1`, `${zap}/p/mens-asics-gel-kayano-32/product/2`, `${zap}/p/womens-asics-superblast-3/product/3`])) : shoePage(), status = url.includes('/p/') ? answer : 200;
      return { exited: Promise.resolve(0), stdout: new Response(Buffer.concat([Buffer.from(`HTTP/1.1 ${status} OK\r\n\r\n`), Buffer.from(body), Buffer.from(`\n${status}`)])).body, stderr: new Response('').body };
    }) as unknown as typeof Bun.spawn), sleep = spyOn(Bun, 'sleep').mockResolvedValue(undefined);
    try {
      const nothing: Offer[] = (await collectPages(store('zappos'), [], now)).offers;
      expect([nothing, opened]).toEqual([[], []]);
      const { offers } = await collectPages(store('zappos'), [watch], now);
      expect(opened).toEqual(['/robots.txt', '/sitemap/product_index.xml', '/sitemap/product/pdp-sitemap-1-1.xml.gz', '/p/mens-asics-superblast-3/product/1']);
      expect(offers).toMatchObject([{ title: 'Superblast 3 Men’s Shoes', price: 15000, available: 1 }]);
      const [again] = await verifyPage(offers[0], store('zappos'), offers[0].checked_at);
      expect(again).toEqual(offers[0]);
      await expect(verifyPage({ ...offers[0], product_id: '/cart' }, store('zappos'), now)).rejects.toThrow('allowlist');
      // A shoe that is there but can't be understood, or a page that fails, is
      // reported; a shoe that is gone is not.
      width = 'mystery';
      await expect(collectPages(store('zappos'), [watch], now)).rejects.toThrow('couldn’t be read');
      width = 'D - Medium'; answer = 500;
      await expect(collectPages(store('zappos'), [watch], now)).rejects.toThrow('couldn’t be read');
      answer = 404;
      expect((await collectPages(store('zappos'), [watch], now)).offers).toEqual([]);
    } finally { mock.mockRestore(); sleep.mockRestore(); }
  });
});
