import { afterEach, expect, spyOn, test } from 'bun:test';
import nodemailer from 'nodemailer';
import { matches, type Env, type Offer, type Watch } from '../src/types';
import { dealSubject, digestEmail } from '../src/email-template';
import { emailReady, sendConfirmation } from '../src/email';
import { refused, sendMail } from '../src/mailer';
import { alreadyTold, receiptsFor, releaseUnsentRecommendations, reserveRecommendation } from '../src/recommendations';
import { handle } from '../src/server';
import { usSize } from '../src/us-sizes';
import { normalizeUs } from '../src/us-shops';
import { sources, validProductHandle, type Product } from '../src/sources';
import { memoryDatabase } from './memory-database';
const now = new Date().toISOString();
const offer: Offer = { id: 'fit2run:1', source_id: 'fit2run', product_id: '1', title: 'Hoka Skyward X', brand: 'HOKA', category: 'daily', fit: 'men', size_system: 'US', size: '11', width: 'standard', colour: 'White', price: 8499, reference_price: 22500, currency: 'USD', image: '', url: 'https://www.fit2run.com/products/x?variant=1', available: 1, checked_at: now };
const watch: Watch = { id: 'w', owner_id: 'local', email: 'me@example.test', kind: 'model', query: 'Hoka Skyward X -2', category: 'any', fit: 'men', size_system: 'US', size: '11', width: 'standard', colour: '', budget: 8500, min_discount: 0, active: 1, created_at: now, consent_at: now };
const env = (over: Partial<Env> = {}): Env => ({ ...memoryDatabase(), MARKET: 'US', OWNER: 'local', APP_URL: 'http://localhost:3000', CRON_SECRET: 'x', GMAIL: { user: 'me@example.test', pass: 'fake' }, ...over });
const sent: any[] = [];
let failure: object | undefined;
const mail = () =>
  spyOn(nodemailer, 'createTransport').mockImplementation((() => ({
    sendMail: async (m: object) => { if (failure) throw Object.assign(new Error('smtp'), failure); sent.push(m); return { messageId: 'id' }; },
    close() {},
  })) as unknown as typeof nodemailer.createTransport);
afterEach(() => { sent.length = 0; failure = undefined; });

test('"-2" keeps Skyward X apart from Skyward X 2', () => {
  expect(matches(watch, offer)).toBe(true);
  expect(matches(watch, { ...offer, title: 'Hoka Skyward X 2' })).toBe(false);
  expect(matches({ ...watch, query: 'Hoka Skyward X 2' }, { ...offer, title: "HOKA MEN'S SKYWARD X 2" })).toBe(true);
  expect(matches({ ...watch, query: 'Hoka Skyward X 2' }, offer)).toBe(false);
  expect(matches({ ...watch, query: 'Asics Superblast 2' }, { ...offer, brand: 'ASICS', title: 'Unisex ASICS Superblast 3' })).toBe(false);
});
test('reads the sizes, widths and departments the added shops use', () => {
  expect(usSize('9.5 M / 11 W')).toEqual({ men: '9.5', women: '11', plain: null });
  expect(usSize('M 11 / W 12.5')).toEqual({ men: '11', women: '12.5', plain: null });
  const row = (title: string, options: string[], values: string[], collection: string) =>
    normalizeUs({ id: 1, title, vendor: 'HOKA', tags: [], product_type: '', handle: 'x', images: [], options: options.map((name, i) => ({ name, position: i + 1 })), variants: [{ id: 2, price: '84.99', compare_at_price: null, available: true, option1: values[0], option2: values[1] ?? null, option3: values[2] ?? null }] } as Product, sources.find((s) => s.id === 'fit2run')!, now, collection).map((o) => `${o.fit} ${o.size} ${o.width}`);
  expect(row('Hoka Skyward X 2', ['Color', 'Width', 'Size'], ['White', 'D', '11'], 'hoka-mens-footwear')).toEqual(['men 11 standard']);
  expect(row('Hoka Skyward X 2', ['Color', 'Width', 'Size'], ['White', 'D', '11'], 'hoka')).toEqual([]);
  expect(row("ASICS MEN AND WOMEN'S SUPERBLAST 3", ['Color', 'Unisex Sizing'], ['Black', 'M11/W12.5'], 'asics')).toEqual(['men 11 standard', 'women 12.5 standard']);
  expect(row("Men's HOKA Skyward X 2", ['Color', 'Shoe fit', 'Shoe size'], ['Black', 'Wide', '11'], 'mens-road-shoes')).toEqual(['men 11 wide']);
  expect(validProductHandle('asics_gel_kayano_32')).toBe(true);
  expect(validProductHandle('../x')).toBe(false);
});
test('Gmail sends to you, and tells a sure refusal from a lost connection', async () => {
  const mock = mail(), e = env();
  try {
    expect(emailReady(e)).toBe(true);
    await sendMail(e, { to: ['me@example.test'], subject: 's', html: 'h', text: 't' }, 'run:hash');
    expect(sent[0]).toMatchObject({ from: { name: 'Shoe Deal Watcher', address: 'me@example.test' }, to: ['me@example.test'], messageId: '<run-hash@deal-watcher.local>' });
    const message = async (f: object) => { failure = f; return sendMail(e, { to: [], subject: '', html: '', text: '' }, 'k').catch((x: Error) => x.message); };
    expect(refused(await message({ code: 'EAUTH', responseCode: 535 }) as string)).toBe(true);
    expect(refused(await message({ code: 'ETIMEDOUT', command: 'CONN' }) as string)).toBe(true);
    expect(refused(await message({ code: 'ESOCKET', command: 'DATA' }) as string)).toBe(false);
  } finally { mock.mockRestore(); }
});
test('the connected address needs no confirmation email', async () => {
  const mock = mail(), e = env();
  try {
    expect(await sendConfirmation(e, { id: 'w', email: 'me@example.test', owner_id: 'local' })).toBe('confirmed');
    expect(sent).toHaveLength(0);
    expect(await sendConfirmation(e, { id: 'w', email: 'other@example.test', owner_id: 'local' })).toBe('sent');
    expect(sent[0].to).toEqual(['other@example.test']);
  } finally { mock.mockRestore(); }
});
test('watches are the same in every browser on this PC', async () => {
  const e = env(), call = (method: string, path: string, cookie: string, body?: object) =>
    handle(new Request(`http://localhost:3000${path}`, { method, headers: { Cookie: `brave_device=${cookie.repeat(64)}`, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) }), e, '');
  expect((await call('POST', '/api/watches', 'a', { ...watch, model: undefined, consent: true })).status).toBe(201);
  const seen = (await (await call('GET', '/api/watchlist', 'b')).json()) as { watches: { query: string; email_verified: number }[] };
  expect(seen.watches).toMatchObject([{ query: 'Hoka Skyward X -2', email_verified: 1 }]);
});
test('emails about a shoe again only when it is cheaper, or a month later', async () => {
  const e = env(), hash = 'h', told = async (price: number) => alreadyTold((await receiptsFor(e, hash)).get('k'), price);
  await e.DB.prepare("INSERT INTO subscribers(email_hash,email,unsubscribe_token) VALUES('h','me@example.test','t')").run();
  await e.DB.prepare("INSERT INTO scan_runs(id,slot_key,status,started_at,heartbeat_at) VALUES('r','r','complete',?,?),('r2','r2','complete',?,?),('r3','r3','complete',?,?)").bind(now, now, now, now, now, now).run();
  for (const id of ['1', '2', '3']) await e.DB.prepare("INSERT INTO digest_jobs(id,run_id,email_hash,candidates,created_at) VALUES(?,?,'h','[]',?)").bind(id, { 1: 'r', 2: 'r2', 3: 'r3' }[id]!, now).run();
  const finish = (id: string, at = now) => e.DB.prepare("UPDATE recommendation_receipts SET status='sent',sent_at=? WHERE job_id=?").bind(at, id).run();
  expect(await reserveRecommendation(e, hash, 'k', '1', 12000)).toBe(true);
  expect(await reserveRecommendation(e, hash, 'k', '2', 9000)).toBe(false); // another email is on its way
  await finish('1');
  expect([await told(12000), await told(11950), await told(11900)]).toEqual([true, true, false]);
  expect(await reserveRecommendation(e, hash, 'k', '2', 12000)).toBe(false);
  expect(await reserveRecommendation(e, hash, 'k', '2', 11000)).toBe(true);
  await releaseUnsentRecommendations(e, '2'); // never sent: the $120 email still counts
  expect([await told(12000), await told(11000)]).toEqual([true, false]);
  expect(await reserveRecommendation(e, hash, 'k', '3', 11000)).toBe(true);
  await finish('3', new Date(Date.now() - 31 * 86400000).toISOString());
  expect(await told(13000)).toBe(false);
});
test('the PC email names the shoe and price, with no links back to this PC', () => {
  expect(dealSubject([offer])).toBe('Hoka Skyward X for $84.99');
  expect(dealSubject([offer, { ...offer, id: '2', title: 'Hoka Skyward X 2', price: 13900 }])).toBe('Hoka Skyward X for $84.99 and 1 more');
  const { html, text } = digestEmail([offer], 'http://localhost:3000', 'http://localhost:3000/u', false, true);
  for (const part of [html, text]) {
    expect(part).not.toContain('localhost');
    expect(part).not.toContain('Lacey');
    expect(part).toContain('Shoe Deal Watcher');
    expect(part).toContain('https://www.fit2run.com/products/x?variant=1');
  }
  expect(digestEmail([offer], 'https://a.test', 'https://a.test/u').html).toContain('Unsubscribe — stop all sale emails');
});
