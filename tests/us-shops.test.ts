import { afterEach, describe, expect, spyOn, test } from 'bun:test';
import { Database } from 'bun:sqlite';
import { usSize, usWidth } from '../src/us-sizes';
import { brandName, normalizeUs, collectUs } from '../src/us-shops';
import { shopsFor, sources, type Product } from '../src/sources';
import { browsed, feedStores, pageStores } from '../src/store-list';
import { warehouseUsListing, warehouseUsOffers } from '../src/warehouse-us';
import { matches, anyPrice, type Env, type Offer, type Statement, type Watch } from '../src/types';
import { shoeCards } from '../src/shoe-identity';
import { offerStatements } from '../src/snapshots';
import { planDigests } from '../src/outbox';
import { handle } from '../src/server';
import { advanceCatalogue } from '../src/catalogue-job';
import { initializeSources, scan } from '../src/scan';
const now = new Date().toISOString();
const altra = sources.find((s) => s.id === 'altra')!,
  heartbreak = sources.find((s) => s.id === 'heartbreak')!;
const shoe = (over: Partial<Product> = {}, sizes = ['10'], width?: string): Product => ({
  id: 1, title: "Men's Torin 8", vendor: 'altra', tags: [], product_type: '', handle: 'torin-8',
  options: [{ name: 'Color', position: 1 }, { name: 'Size', position: 2 }, ...(width ? [{ name: 'Width', position: 3 }] : [])],
  images: [],
  variants: sizes.map((s, i) => ({ id: 10 + i, price: '112.00', compare_at_price: '140.00', available: true, option1: 'Black', option2: s, option3: width ?? null })),
  ...over,
});
const offer: Offer = { id: 'altra:1', source_id: 'altra', product_id: '1', title: "Men's Lone Peak 9", brand: 'ALTRA', category: 'trail', fit: 'men', size_system: 'US', size: '10', width: 'standard', colour: 'Black', price: 11000, reference_price: null, currency: 'USD', image: '', url: 'https://www.altrarunning.com/en-us/products/x?variant=1', available: 1, checked_at: now };
const watch: Watch = { id: 'w', owner_id: 'o', email: 'a@example.test', kind: 'model', query: 'Altra Lone Peak 9', category: 'any', fit: 'men', size_system: 'US', size: '10', width: 'standard', colour: '', budget: 12000, min_discount: 0, active: 1, created_at: now, consent_at: now };

describe('US sizes', () => {
  test('reads every labeling style seen in the shops', () => {
    expect(usSize('10.5')).toEqual({ men: null, women: null, plain: '10.5' });
    expect(usSize('10.0')?.plain).toBe('10');
    for (const raw of ['M10 / W11.5', 'M10 / W 11.5', 'M10 (W11.5)', '10(W11.5)', '10 (W11.5)', 'M10/W11.5', 'M10 W11.5)', 'W11.5 (M10)', 'M10 (W(11.5)', 'M10(W11.5)', '10(W11.5', '10(W.11.5)', 'M10 ( W11.5)', '11.5W / 10M'])
      expect({ raw, ...usSize(raw) }).toEqual({ raw, men: '10', women: '11.5', plain: null });
  });
  test('refuses sizes it cannot be sure about', () => {
    for (const raw of ['10 (11.5)', 'M10 (11.5)', 'M10 / W15', 'L', '41.5', '', '10.3']) expect(usSize(raw)).toBeNull();
  });
  test('letter widths depend on the department', () => {
    expect([usWidth('D', 'men'), usWidth('D', 'women')]).toEqual(['standard', 'wide']);
    expect([usWidth('2E', 'men'), usWidth('2E', 'women')]).toEqual(['wide', 'xwide']);
    expect([usWidth('B', 'men'), usWidth('B', 'women')]).toEqual(['narrow', 'standard']);
    expect([usWidth('Regular', 'men'), usWidth('Wide', 'women'), usWidth('??', 'men')]).toEqual(['standard', 'wide', null]);
    // Zappos writes the letter and the word; the word settles it.
    expect(['D - Medium', 'EE - Wide', '4E - Extra Wide', 'Wide (2E)', '2A - Narrow'].map((w) => usWidth(w, 'men'))).toEqual(['standard', 'wide', 'xwide', 'wide', 'narrow']);
    expect([usWidth('B - Medium', 'women'), usWidth('D - Wide', 'women'), usWidth('X-Wide', 'women'), usWidth('Z - Other', 'men')]).toEqual(['standard', 'wide', 'xwide', null]);
  });
  test('a trademark sign doesn’t make a second brand', () => {
    expect([brandName('ASICS®'), brandName('Under Armour™'), brandName(' Hoka One One® ')]).toEqual(['ASICS', 'UNDER ARMOUR', 'HOKA']);
  });
});

describe('Shopify US shops', () => {
  test('keeps US size, width, dollars and list price', () => {
    const [o] = normalizeUs(shoe({}, ['10'], 'Wide'), altra, now, 'mens-road-running-shoes');
    expect(o).toMatchObject({ size_system: 'US', size: '10', width: 'wide', fit: 'men', price: 11200, reference_price: 14000, currency: 'USD', category: 'daily', colour: 'Black' });
    expect(o.url).toBe('https://www.altrarunning.com/en-us/products/torin-8?variant=10');
  });
  test('dual sizes go to the listed department, or both when none is listed', () => {
    const rows = (title: string) => normalizeUs(shoe({ title }, ['M10 / W11.5']), heartbreak, now).map((o) => `${o.fit} ${o.size}`);
    expect(rows('Nike Alphafly')).toEqual(['men 10', 'women 11.5']);
    expect(rows("Nike Alphafly Women's")).toEqual(['women 11.5']);
    expect(normalizeUs(shoe({ title: 'Nike Alphafly' }), heartbreak, now)).toHaveLength(0);
    expect(normalizeUs(shoe({ title: "Men's Running Socks" }), heartbreak, now)).toHaveLength(0);
  });
  test('refuses the whole shop when it is not charging US dollars', async () => {
    const reply = (cookie: string, country = 'US', currency = 'USD') =>
      spyOn(Bun, 'spawn').mockImplementation(((args: string[]) => {
        const url = new URL(args.at(-1)!);
        expect(args[args.indexOf('--user-agent') + 1]).toStartWith('DealWatcher/');
        const body = url.pathname === '/robots.txt' ? 'User-agent: *\nDisallow: /cart' : url.pathname.endsWith('/meta.json') ? JSON.stringify({ country, currency }) : JSON.stringify({ products: [shoe()] });
        return { exited: Promise.resolve(0), stdout: new Response(`HTTP/1.1 200 OK\r\nSet-Cookie: cart_currency=${cookie}; path=/\r\n\r\n${body}\n200`).body, stderr: new Response('').body };
      }) as unknown as typeof Bun.spawn);
    const source = { ...heartbreak, collections: ['mens-footwear'] };
    let mock = reply('USD');
    try {
      expect((await collectUs(source, now)).offers).toHaveLength(1);
      mock.mockRestore();
      mock = reply('MXN');
      await expect(collectUs(source, now)).rejects.toThrow('MXN');
      mock.mockRestore();
      mock = reply('USD', 'NL', 'EUR');
      await expect(collectUs(source, now)).rejects.toThrow('did not confirm US dollar prices');
    } finally {
      mock.mockRestore();
    }
  }, 20000);
});

describe('Running Warehouse US', () => {
  const url = 'https://www.runningwarehouse.com/adidas_adizero_Evo_SL_Woven/descpage-AESLWMA.html';
  test('reads size, width, stock and both prices from a real page', async () => {
    const html = await Bun.file('fixtures/warehouse-us-product.html').text(),
      rows = warehouseUsOffers(html, url, now);
    expect(rows.map((o) => [o.size, o.width, o.available])).toEqual([['8.5', 'standard', 1], ['9', 'standard', 0], ['9.5', 'standard', 1]]);
    expect(rows[0]).toMatchObject({ title: 'adidas adizero Evo SL Woven Men’s Shoes', brand: 'ADIDAS', fit: 'men', price: 11988, reference_price: 15000, currency: 'USD', size_system: 'US', colour: 'Black/White/Car', url });
    expect(() => warehouseUsOffers(html.replaceAll('content="USD"', 'content="MXN"'), url, now)).toThrow('US dollar');
  });
  const card = (code: string, name: string, price: string, list = '200.00', site = 'https://www.runningwarehouse.com') =>
    `<div class="cattable-wrap-cell gtm_impression" data-code="${code}" data-gtm_impression_name="${name}" data-gtm_impression_price="${price}" data-gtm_impression_brand="Brooks" data-gtm_impression_category="Shoes / Men's"><a href="\r${site}/x/descpage-${code}.html\r">x</a><span class="is-crossout">$${list}</span></div>`;
  const ghost = { ...watch, query: 'Ghost 17', budget: 12000 };
  test('opens only watched shoes that could meet the price', () => {
    const html = [card('G17A', 'Brooks Ghost 17 Men&apos;s Shoes Black', '99.95'), card('G17B', 'Brooks Ghost 17 Men&apos;s Shoes Blue', '129.95'), card('G16A', 'Brooks Ghost 16 Men&apos;s Shoes', '79.95'), card('G17C', 'Brooks Ghost 17 Men&apos;s Shoes Red', '89.95')].join('');
    const codes = (watches: Watch[]) => warehouseUsListing(html, '', watches).products.map((p) => p.slice(-9, -5));
    expect(codes([ghost])).toEqual(['G17C', 'G17A']);
    expect(codes([{ ...ghost, budget: anyPrice, min_discount: 55 }])).toEqual(['G17C']);
    expect(codes([{ ...ghost, fit: 'women' }])).toEqual([]);
    expect(codes([])).toEqual([]);
    expect(warehouseUsListing(html, '', []).listed).toBe(4);
    expect(() => warehouseUsListing('<p>Access denied</p>', '', [ghost])).toThrow('missing');
    expect(() => warehouseUsListing(card('A', 'Brooks Ghost 17', '99.95', '200.00', 'https://evil.test'), '', [ghost])).toThrow('Unapproved');
  });
  test('a check reads two sale pages plus watched shoes, and an empty result is valid', async () => {
    const page = await Bun.file('fixtures/warehouse-us-product.html').text(), requested: string[] = [];
    const mock = spyOn(Bun, 'spawn').mockImplementation(((args: string[]) => {
      const { pathname } = new URL(args.at(-1)!);
      requested.push(pathname);
      const body = pathname === '/robots.txt' ? 'User-agent: *\nDisallow: /zzz/' : pathname.startsWith('/catpage') ? Array.from({ length: 40 }, (_, i) => card(`${pathname.slice(13, 15)}${i}`, 'Brooks Ghost 17 Men&apos;s Shoes', '99.95')).join('') : page;
      return { exited: Promise.resolve(0), stdout: new Response(`HTTP/1.1 200 OK\r\n\r\n${body}\n200`).body, stderr: new Response('').body };
    }) as unknown as typeof Bun.spawn),
      sleep = spyOn(Bun, 'sleep').mockImplementation((async () => {}) as typeof Bun.sleep);
    try {
      for (const watches of [[ghost], []]) {
        requested.length = 0;
        const env = await database();
        await env.DB.prepare("INSERT INTO sources(id,name,url,adapter) VALUES('rwus','Running Warehouse','https://x.test','catalogue')").run();
        await env.DB.prepare("INSERT INTO scan_runs(id,slot_key,status,started_at,completed_at,heartbeat_at) VALUES('run','slot','complete',?,?,?)").bind(now, now, now).run();
        for (const w of watches) await add(env, w);
        let step: Awaited<ReturnType<typeof advanceCatalogue>>;
        do step = await advanceCatalogue(env, 'run', 'rwus'); while (!step.done);
        expect(step).toMatchObject({ status: 'complete' });
        expect(requested.filter((p) => p.startsWith('/catpage'))).toHaveLength(2);
        expect(requested.filter((p) => p.startsWith('/x/'))).toHaveLength(watches.length ? 24 : 0);
        expect((await env.DB.prepare("SELECT status FROM sources WHERE id='rwus'").first<{ status: string }>())!.status).toBe('live');
      }
    } finally {
      mock.mockRestore();
      sleep.mockRestore();
    }
  }, 20000);
});

describe('Your thresholds', () => {
  test('a target price needs no sale; a minimum discount does', () => {
    expect(matches(watch, offer)).toBe(true);
    expect(matches({ ...watch, budget: 10000 }, offer)).toBe(false);
    const byDiscount = { ...watch, budget: anyPrice, min_discount: 10 };
    expect(matches(byDiscount, offer)).toBe(false);
    expect(matches(byDiscount, { ...offer, reference_price: 12500 })).toBe(true);
  });
  test('width and the exact model must match', () => {
    expect(matches(watch, { ...offer, width: 'wide' })).toBe(false);
    expect(matches({ ...watch, width: '' }, { ...offer, width: 'wide' })).toBe(true);
    expect(matches(watch, { ...offer, title: "Men's Lone Peak 9+" })).toBe(false);
    expect(matches({ ...watch, query: 'Lone Peak 9+' }, { ...offer, title: "Men's Lone Peak 9+" })).toBe(true);
    expect(shoeCards([offer, { ...offer, id: 'altra:2', width: 'wide' }])[0].options).toHaveLength(2);
    expect(shoeCards([offer, { ...offer, id: 'altra:3', title: "Men's Lone Peak 9+" }])).toHaveLength(2);
  });
});

const open: Database[] = [];
afterEach(() => open.splice(0).forEach((d) => d.close()));
async function database(): Promise<Env> {
  const db = new Database(':memory:');
  open.push(db);
  db.exec('PRAGMA foreign_keys=ON');
  for (const { tag } of (await Bun.file('drizzle/meta/_journal.json').json()).entries) db.exec(await Bun.file(`drizzle/${tag}.sql`).text());
  const statement = (sql: string, args: any[] = []): Statement => ({ bind: (...v) => statement(sql, v), all: async <T>() => ({ results: db.query(sql).all(...args) as T[] }), first: async <T>() => (db.query(sql).get(...args) ?? null) as T | null, run: async () => db.query(sql).run(...args) });
  return { MARKET: 'US', DB: { prepare: (s) => statement(s), batch: async (s) => { for (const q of s) await q.run(); } } };
}
const add = (env: Env, w: Watch) =>
  env.DB.prepare("INSERT INTO watches(id,owner_id,email,kind,query,category,fit,size_system,size,width,colour,budget,min_discount,created_at,consent_at,unsubscribe_token,email_verified) VALUES(?,?,?,?,?,?,?,?,?,?,'',?,?,?,?,?,1)").bind(w.id, w.owner_id, w.email, w.kind, w.query, w.category, w.fit, w.size_system, w.size, w.width, w.budget, w.min_discount, now, now, w.id).run();
test('a watched shoe is found even behind 60 cheaper shoes in the same size', async () => {
  const env = await database();
  await env.DB.prepare("INSERT INTO sources(id,name,url,adapter,status,live_snapshot_id) VALUES('altra','Altra','https://x.test','shopify-us','live','snap')").run();
  await env.DB.prepare("INSERT INTO scan_runs(id,slot_key,status,started_at,completed_at,heartbeat_at) VALUES('run','slot','complete',?,?,?)").bind(now, now, now).run();
  const cheaper = Array.from({ length: 80 }, (_, i) => ({ ...offer, id: `altra:c${i}`, product_id: `c${i}`, title: `Men's Other ${i}`, price: 5000 }));
  await env.DB.batch(offerStatements(env, 'run', [...cheaper, offer, { ...offer, id: 'altra:wide', width: 'wide', price: 9000 }], 'snap'));
  await add(env, watch);
  expect(await planDigests(env, 'run')).toMatchObject({ planned: 1 });
  const job = await env.DB.prepare('SELECT candidates FROM digest_jobs').first<{ candidates: string }>();
  expect(JSON.parse(job!.candidates).map((c: { offerId: string }) => c.offerId)).toEqual(['altra:1']);
});
test('the form accepts a price, a discount or both, but not neither', async () => {
  const env = await database();
  const post = async (over: object) =>
    (await handle(new Request('https://shoe.test/api/watches', { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: `brave_device=${'a'.repeat(64)}` }, body: JSON.stringify({ kind: 'model', query: 'Ghost 17', fit: 'men', size: '15.5', size_system: 'US', width: 'wide', consent: true, email: 'a@example.test', budget: null, min_discount: 0, ...over }) }), env, '')).status;
  expect(await post({ budget: 9000 })).toBe(201);
  expect(await post({ min_discount: 15 })).toBe(201);
  expect(await post({ budget: 9000, min_discount: 15 })).toBe(201);
  expect(await post({})).toBe(400);
  expect(await post({ budget: 9000, width: 'huge' })).toBe(400);
  expect((await env.DB.prepare('SELECT width FROM watches').first<{ width: string }>())?.width).toBe('wide');
});
test('the US app lists only US shops; the original list is unchanged', () => {
  expect(shopsFor({ MARKET: 'US' }).map((s) => s.id)).toEqual(['rwus', 'altra', 'heartbreak', 'fit2run', 'runnersplus', 'lukes', 'fleetfeet', 'ebay', 'stockx', 'portland', ...[...feedStores, ...pageStores].map((s) => s.id)]);
  expect(shopsFor({})).toHaveLength(8);
});
test('a shop that refused us is not contacted again for 12 hours', async () => {
  const env = await database(), hosts = new Set<string>();
  await initializeSources(env);
  await env.DB.prepare("UPDATE sources SET error='Retailer paused: HTTP 403; retry after 12 hours',last_attempt=? WHERE id='heartbreak'").bind(now).run();
  const mock = spyOn(Bun, 'spawn').mockImplementation(((args: string[]) => {
    hosts.add(new URL(args.at(-1)!).hostname);
    return { exited: Promise.resolve(0), stdout: new Response('HTTP/1.1 403\r\n\r\n\n403').body, stderr: new Response('').body };
  }) as unknown as typeof Bun.spawn);
  try {
    const { reports } = await scan(env);
    // With nothing watched, stores that only look up watched shoes aren't contacted either.
    const asked = [...feedStores, ...pageStores.filter((s) => browsed(s.id))].map((s) => new URL(s.url).hostname);
    expect([...hosts].sort()).toEqual(['lukeslocker.com', 'portlandrunning.com', 'www.altrarunning.com', 'www.fit2run.com', 'www.runnersplus.com', ...asked].sort());
    const quiet = new Set(pageStores.filter((s) => !browsed(s.id)).map((s) => s.name));
    expect(new Set(reports!.filter((r) => !quiet.has(r.source)).map((r) => r.status))).toEqual(new Set(['unavailable']));
  } finally {
    mock.mockRestore();
  }
}, 20000);
test('a color without its own photo never borrows another color’s', () => {
  const variant = (id: number, color: string, src?: string) => ({ ...shoe().variants[0], id, option1: color, featured_image: src ? { src } : null });
  const images = [{ src: 'https://cdn.shopify.com/first.jpg' }] as Product['images'];
  const photos = (variants: unknown[]) => normalizeUs(shoe({ images, variants: variants as Product["variants"] }), altra, now).map((o) => o.image);
  expect(photos([variant(1, 'Black', 'https://cdn.shopify.com/black.jpg'), variant(2, 'White')])).toEqual(['https://cdn.shopify.com/black.jpg', '']);
  expect(photos([variant(1, 'Black')])).toEqual(['https://cdn.shopify.com/first.jpg']);
});
