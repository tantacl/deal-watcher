import { afterEach, beforeEach, expect, test } from 'bun:test';
import { checkBids, highestBid, outbidMessage, worthTelling } from '../src/bid-check';
import { bidProblem, bidState, nextBid, stockxLink, type BidResults, type SavedBid } from '../src/bids';
import { forgetTokens } from '../src/marketplaces';
import type { Env } from '../src/types';
const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });
const env = { APP_URL: 'https://app.test/', STOCKX: { id: 'c', secret: 's', key: 'k', refresh: 'r' }, STOCKX_GAP: 0 } as Env;
const bid: SavedBid = { id: 'b1', slug: 'hoka-skyward-x-2-white', fit: 'men', size: '11', amount: 12000, changed_at: '2026-12-27T00:00:00.000Z' };
let high: string | null, asked: string[], sent: { subject: string; text: string }[], broken: number;
const send: any = async (_: Env, m: any) => { sent.push(m); return {}; };
beforeEach(() => {
  forgetTokens();
  [high, asked, sent, broken] = ['120', [], [], 0];
  globalThis.fetch = (async (url: string) => {
    asked.push(String(url));
    if (/oauth/.test(url)) return Response.json({ access_token: 't', expires_in: 3600 });
    if (broken) return new Response('', { status: broken });
    if (/search/.test(url)) return Response.json({ products: [{ productId: 'other', urlKey: 'hoka-skyward-x-2-white-wide', title: 'Wide' }, { productId: 'p1', urlKey: bid.slug, title: 'Hoka Skyward X 2 White' }], hasNextPage: false });
    if (/variants$/.test(url)) return Response.json([['v10', '10'], ['v11', '11']].map(([variantId, size]) => ({ variantId, sizeChart: { defaultConversion: { size, type: 'us m' } } })));
    return Response.json({ currencyCode: 'USD', highestBidAmount: high });
  }) as any;
});
const check = (before: BidResults | null, b = bid) => checkBids(env, [b], before, send);

test('an outbid is reported once per new high bid, with both amounts and the next one', async () => {
  let { results } = await check(null);
  expect(bidState(bid, results.bids.b1)).toBe('top');
  expect(sent).toHaveLength(0);
  high = '125';
  ({ results } = await check(results));
  expect(sent).toHaveLength(1);
  expect(sent[0].subject).toBe('Outbid at $125: Hoka Skyward X 2 White');
  for (const words of ['Your bid: $120', 'New high bid: $125', 'Bid $126 on StockX: https://stockx.com/hoka-skyward-x-2-white?size=11', 'https://app.test/#raise=b1']) expect(sent[0].text).toContain(words);
  ({ results } = await check(results));
  high = '123';
  ({ results } = await check(results));
  expect(sent).toHaveLength(1);
  high = '130';
  ({ results } = await check(results));
  expect(sent).toHaveLength(2);
  // Raised, then beaten again at an amount already reported.
  const raised = { ...bid, amount: 12800 };
  await check(results, raised);
  expect(sent).toHaveLength(3);
});
test('being on top again makes the next outbid news again', async () => {
  high = '125';
  let { results } = await check(null);
  high = '120';
  ({ results } = await check(results));
  high = '125';
  await check(results);
  expect(sent).toHaveLength(2);
});
test('the shoe is looked up once, and again only when the link or size changes', async () => {
  const { results } = await check(null);
  expect(results.bids.b1).toMatchObject({ product: 'p1', variant: 'v11', high: 12000 });
  asked = [];
  await check(results);
  expect(asked.filter((u) => /search|variants$/.test(u))).toHaveLength(0);
  const other = await check(results, { ...bid, size: '10' });
  expect(other.results.bids.b1.variant).toBe('v10');
  const none = await check(results, { ...bid, size: '15' });
  expect(none.results.bids.b1.problem).toContain('men’s US 15');
  expect((await check(null, { ...bid, slug: 'not-a-shoe' })).results.bids.b1.problem).toContain('doesn’t know this link');
});
test('a StockX outage keeps what was known and sends nothing', async () => {
  high = '125';
  let { results } = await check(null);
  broken = 503;
  for (let i = 1; i <= 4; i++) { ({ results } = await check(results)); expect(results.failures).toBe(i); }
  expect(results.bids.b1).toMatchObject({ high: 12500, told: { high: 12500, amount: 12000 } });
  expect(sent).toHaveLength(1);
  broken = 0;
  expect((await check(results)).results.failures).toBe(0);
  expect(sent).toHaveLength(1);
  expect([1, 2, 3, 23, 24, 48].filter(worthTelling)).toEqual([2, 24, 48]);
});
test('an email that could not be sent is tried again', async () => {
  high = '125';
  const { results } = await checkBids(env, [bid], null, (async () => { throw new Error('Email provider HTTP 500'); }) as any);
  expect(results.bids.b1.told).toBeUndefined();
  await check(results);
  expect(sent).toHaveLength(1);
});
test('no bids, a lower bid and other currencies', async () => {
  high = null;
  const { results } = await check(null);
  expect(bidState(bid, results.bids.b1)).toBe('lower');
  expect(bidState({ ...bid, changed_at: '2099-01-01T00:00:00.000Z' }, results.bids.b1)).toBe('waiting');
  expect(() => highestBid({ currencyCode: 'MXN', highestBidAmount: '2000' })).toThrow();
  expect([12500, 12550].map(nextBid)).toEqual([12600, 12600]);
});
test('links are read however they were copied', () => {
  expect(stockxLink('https://stockx.com/hoka-skyward-x-2-white?size=11&x=1')).toEqual({ slug: bid.slug, size: '11' });
  expect(stockxLink('Look: https://www.stockx.com/es-mx/hoka-skyward-x-2-white')).toEqual({ slug: bid.slug });
  expect(stockxLink('stockx.com/buy/hoka-skyward-x-2-white')).toEqual({ slug: bid.slug });
  for (const no of ['', 'hoka skyward', 'https://stockx.com/', 'https://stockx.com.evil.test/a-b', 'https://example.com/a-b', 'https://stockx.com/help/articles/a-b']) expect(stockxLink(no)).toBeNull();
  expect(bidProblem(bid)).toBeNull();
  for (const bad of [{ slug: '' }, { slug: '../x-y' }, { size: '30' }, { fit: 'kids' }, { fit: 'women' }, { amount: 12050 }, { amount: NaN }, { amount: 0 }]) expect(bidProblem({ ...bid, ...bad })).not.toBeNull();
});
test('StockX’s text can’t become links or mentions in an alert', () => {
  const m = outbidMessage(bid, '<b>@someone</b> [x](http://evil.test)', 12500, 'https://app.test/', 'me');
  expect(m.html).not.toContain('<b>@');
  expect(m.markdown).not.toContain('@someone');
  expect(m.markdown).not.toContain('](http://evil');
  expect(m.markdown).toEndWith('@me');
});
