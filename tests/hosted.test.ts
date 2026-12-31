import { afterEach, describe, expect, test } from 'bun:test';
import { alertIssue } from '../src/alert-issue';
import { colorway } from '../src/colorway';
import { sendMail } from '../src/mailer';
import { groupOffers } from '../src/offer-groups';
import { asWatch, inSize, twoPerColorway, watchProblem, watchTitle, type SavedWatch } from '../src/saved';
import { planDigests, dispatchDigests } from '../src/outbox';
import { anyPrice, matches, type Env, type Offer } from '../src/types';
import { memoryDatabase } from './memory-database';
const offer = (over: Partial<Offer> = {}): Offer => ({ id: 'a', source_id: 'fleetfeet', product_id: 'p', title: 'ASICS Superblast 3', brand: 'ASICS', category: 'daily', fit: 'men', size_system: 'US', size: '11', width: 'standard', colour: 'Black', price: 14999, reference_price: 20000, currency: 'USD', image: 'https://img.test/a.jpg', url: 'https://www.fleetfeet.com/a', available: 1, checked_at: new Date().toISOString(), ...over });
const watch: SavedWatch = { id: 'w1', kind: 'model', query: 'Asics Superblast 3', category: 'any', fit: 'men', size: '11', width: 'standard', budget: 16500, min_discount: 0, active: 1, created_at: '2026-12-26T00:00:00.000Z' };
const env = (over: Partial<Env> = {}): Env => ({ ...memoryDatabase(), MARKET: 'US', OWNER: 'local', APP_URL: 'https://example.test/', ALERTS: { repo: 'me/data', token: 't', mention: 'me' }, ...over });
const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });
describe('colorways', () => {
  test('every store’s way of writing one becomes X/Y', () => {
    for (const [from, to] of [
      ['Black - Black', 'Black/Black'], ['Illuminate Yellow / Energy Aqua', 'Illuminate Yellow/Energy Aqua'], ['Murk-Black', 'Murk/Black'], ['Glacier | Wolf', 'Glacier/Wolf'], ['Virtual Blue- Cloudless', 'Virtual Blue/Cloudless'],
      ['White/Spark//Black', 'White/Spark/Black'], ['Chalk/White-Sea Glass-Light Smoke Grey(ESS)', 'Chalk/White/Sea Glass/Light Smoke Grey (ESS)'], ['Black with NB 103 White and White', 'Black/NB 103 White/White'],
      ['50th Anniversary Edition: White / Prussian Blue', '50th Anniversary Edition: White/Prussian Blue'], ['Meteorite with White (Sydney McLaughlin-Levrone)', 'Meteorite/White (Sydney McLaughlin-Levrone)'],
      ['Off-White Textile', 'Off-White Textile'], ['Multi-Color/Black-Volt-White', 'Multi-Color/Black/Volt/White'], ['Dash Grey/Zero Metalic/Hi-Res Yellow', 'Dash Grey/Zero Metalic/Hi-Res Yellow'], ['Pink', 'Pink'], ['', ''],
    ]) expect(colorway(from)).toBe(to);
  });
  test('alerts use it, and list a color once however stores write it', () => {
    const body = alertIssue([offer({ colour: 'Black - Black' })], [offer({ id: 'x', colour: 'Black / Black', source_id: 'altra' }), offer({ id: 'y', colour: 'White-Blue', source_id: 'altra' })], 'https://example.test/', 'me');
    expect(body).toContain('Black/Black');
    expect(body).toContain('White/Blue:');
    expect(body.match(/Black\/Black/g)).toHaveLength(1);
  });
});
describe('saved watches', () => {
  test('a good watch passes and unusable ones say why', () => {
    expect(watchProblem(watch)).toBeNull();
    for (const bad of [{ query: ' ' }, { size: '11.3' }, { size: '40' }, { budget: 900 }, { budget: NaN }, { min_discount: 95 }, { budget: anyPrice }, { width: 'huge' }, { fit: 'women' }, { fit: 'kids' }, { size: '3' }, { category: 'shoes' }, { id: '../x' }]) expect(watchProblem({ ...watch, ...bad })).toBeString();
    expect(watchProblem({ ...watch, budget: anyPrice, min_discount: 30 })).toBeNull();
  });
  test('saved results still match watches, with the right link for each size', () => {
    const groups = groupOffers([offer(), offer({ id: 'b', size: '12', url: 'https://www.fleetfeet.com/b' }), offer({ id: 'c', price: 19000 })]);
    const found = inSize(groups, '11').filter((o) => matches(asWatch(watch), o));
    expect(found.map((o) => [o.price, o.url])).toEqual([[14999, 'https://www.fleetfeet.com/a']]);
    expect(inSize(groups, '12')[0].url).toBe('https://www.fleetfeet.com/b');
  });
});
describe('alerts as GitHub issues', () => {
  test('the issue names the shoe, price, store and other colors', () => {
    const body = alertIssue([offer()], [offer({ id: 'x', colour: 'White', price: 15500, source_id: 'altra' })], 'https://example.test/', 'me');
    for (const part of ['ASICS Superblast 3', '$149.99', '25% off', 'Fleet Feet', 'US 11', 'Black', 'White: $155', '@me']) expect(body).toContain(part);
  });
  test('store text can’t become links, mentions, HTML or formatting', () => {
    const body = alertIssue([offer({ title: '<img src=x> @someone [a](http://evil.test) #1 `x`', colour: '**red** <script>', url: 'https://www.fleetfeet.com/a>b c' })], [], 'https://example.test/', 'me');
    for (const bad of ['<img src=x>', '@someone', '[a](http', ' #1', '<script>', '**red**', 'a>b']) expect(body).not.toContain(bad);
  });
  test('it goes only to the private repository, without an email address', async () => {
    const calls: { url: string; body: string }[] = [];
    globalThis.fetch = (async (url: string, init: RequestInit) => { calls.push({ url: String(url), body: String(init.body) }); return Response.json({ number: 7 }, { status: 201 }); }) as unknown as typeof fetch;
    const message = { from: 'x', to: ['me'], subject: 'A deal', html: '<p>hi</p>', text: 'hi', markdown: '**hi**' } as Parameters<typeof sendMail>[1];
    expect(await sendMail(env(), message, 'k')).toEqual({ id: '7' });
    expect(calls).toEqual([{ url: 'https://api.github.com/repos/me/data/issues', body: JSON.stringify({ title: 'A deal', body: '**hi**' }) }]);
  });
  test('a refused issue is reported as a failure', async () => {
    globalThis.fetch = (async () => new Response('{}', { status: 410 })) as unknown as typeof fetch;
    expect(sendMail(env(), { from: 'x', to: ['me'], subject: 's', html: '', text: '' } as Parameters<typeof sendMail>[1], 'k')).rejects.toThrow('410');
  });
});

describe('two results per colorway', () => {
  const offer = (source_id: string, price: number, colour: string, title = 'Asics Superblast 3', product_id = source_id) => ({ source_id, product_id, title, brand: 'ASICS', fit: 'men', colour, price }) as Offer;
  const kept = (list: Offer[]) => twoPerColorway(list, (o) => o).map((o) => `${o.source_id} ${o.price}`);
  test('keeps the first two, however each store writes the color and name', () => {
    expect(kept([offer('a', 1, 'Yellow / Aqua'), offer('b', 2, 'YELLOW - AQUA', "ASICS MEN AND WOMEN'S SUPERBLAST 3"), offer('c', 3, 'Yellow/Aqua'), offer('d', 4, 'Black/Black')])).toEqual(['a 1', 'b 2', 'd 4']);
  });
  test('counts each shoe on its own, and never merges listings without a color', () => {
    expect(kept([offer('a', 1, 'Black'), offer('b', 2, 'Black'), offer('c', 3, 'Black', 'Asics Superblast 2')])).toHaveLength(3);
    expect(kept([offer('a', 1, ''), offer('b', 2, ''), offer('c', 3, '')])).toHaveLength(3);
  });
});

test('a watch that skips a version is still called by its plain name', () => {
  expect(['Hoka Skyward X -2', 'Hoka Skyward X 2', 'Asics GT-2000 14', '-2'].map(watchTitle)).toEqual(['Hoka Skyward X', 'Hoka Skyward X 2', 'Asics GT-2000 14', '-2']);
  // The skipped version itself still counts.
  const w = { ...asWatch({ ...watch, query: 'Hoka Skyward X -2' }) };
  expect([matches(w, offer({ title: 'Hoka Skyward X', brand: 'HOKA' })), matches(w, offer({ title: 'Hoka Skyward X 2', brand: 'HOKA' }))]).toEqual([true, false]);
});
