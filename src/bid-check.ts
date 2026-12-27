import { text as plain, link } from './alert-issue';
import { bidKey, bidProblem, bidState, bidUrl, maxBids, nextBid, slugTitle, type BidResults, type BidStatus, type SavedBid } from './bids';
import { escapeHtml } from './email-template';
import { sendMail, type Message } from './mailer';
import { stockx, stockxVariantFor } from './marketplaces';
import { money, type Env } from './types';
const id = /^[\w-]{1,80}$/;
const usd = (cents: number) => money(cents, 'USD');
export function highestBid(data: any): number | null {
  if (data?.currencyCode !== 'USD') throw new Error('StockX didn’t answer in US dollars');
  const n = Math.round(Number(data.highestBidAmount ?? data.standardMarketData?.highestBidAmount ?? 0) * 100);
  return n > 0 ? n : null;
}
async function findShoe(env: Env, bid: SavedBid): Promise<Pick<BidStatus, 'title' | 'product' | 'variant' | 'problem'>> {
  const words = bid.slug.split('-');
  for (const query of new Set([words.join(' '), words.slice(0, 5).join(' ')])) {
    for (let page = 1; page <= 2; page++) {
      const reply = await stockx(env, `/catalog/search?${new URLSearchParams({ query, pageNumber: String(page), pageSize: '50' })}`),
        found = (reply?.products ?? []).find((p: any) => p.urlKey === bid.slug && id.test(p.productId));
      if (found) {
        const title = String(found.title || slugTitle(bid.slug)).slice(0, 120),
          variant = stockxVariantFor((await stockx(env, `/catalog/products/${found.productId}/variants`)) ?? [], bid.size, bid.fit)?.variantId;
        return variant && id.test(variant) ? { title, product: found.productId, variant } : { title, problem: `StockX doesn’t list this shoe in ${bid.fit === 'women' ? 'women’s' : 'men’s'} US ${bid.size}.` };
      }
      if (!reply?.hasNextPage) break;
    }
  }
  return { problem: 'StockX doesn’t know this link. Edit the bid and paste it again.' };
}
export function outbidMessage(bid: SavedBid, title: string, high: number, appUrl: string, mention?: string): Message {
  const raise = usd(nextBid(high)),
    size = `${bid.fit === 'women' ? 'Women’s' : 'Men’s'} US ${bid.size}`,
    saved = `${appUrl}#raise=${bid.id}`,
    how = `The first button opens the shoe on StockX, where you enter ${raise} and confirm. Then use the second one, so the app watches your new bid. You only hear about this again if the highest bid goes up.`,
    button = (label: string, url: string, filled: boolean) => `<a href="${escapeHtml(url)}" style="display:block;margin:0 0 12px;padding:15px 14px;border:2px solid #801834;border-radius:8px;text-align:center;text-decoration:none;font:600 17px/1.4 Arial,sans-serif;${filled ? 'background:#801834;color:#ffffff' : 'background:#ffffff;color:#801834'}">${escapeHtml(label)}</a>`,
    row = (label: string, value: string) => `<tr><td style="padding:4px 18px 4px 0;font:16px/1.5 Arial,sans-serif;color:#565761">${label}</td><td style="font:700 20px/1.5 Arial,sans-serif;color:#241a2e">${value}</td></tr>`;
  return {
    to: ['me'],
    subject: `Outbid at ${usd(high)}: ${title}`,
    text: `You were outbid on StockX.\n\n${title}\n${size}\n\nYour bid: ${usd(bid.amount)}\nNew high bid: ${usd(high)}\n\nBid ${raise} on StockX: ${bidUrl(bid)}\nI raised my bid: ${saved}\n\n${how.replace('first button', 'first link')}`,
    html: `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0;padding:24px 16px;background:#ffffff"><div style="max-width:480px;margin:0 auto"><h1 style="margin:0 0 6px;font:700 24px/1.3 Arial,sans-serif;color:#241a2e">${escapeHtml(title)}</h1><p style="margin:0 0 16px;font:16px/1.5 Arial,sans-serif;color:#565761">You were outbid on StockX · ${size}</p><table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 22px">${row('Your bid', usd(bid.amount))}${row('New high bid', usd(high))}</table>${button(`Bid ${raise} on StockX`, bidUrl(bid), true)}${button('I Raised My Bid', saved, false)}<p style="margin:16px 0 0;font:14px/1.6 Arial,sans-serif;color:#565761">${how}</p></div></body></html>`,
    markdown: `## ${plain(title)}\n\nYou were outbid on StockX · ${size}\n\n| Your bid | New high bid |\n| --- | --- |\n| **${usd(bid.amount)}** | **${usd(high)}** |\n\n### ${link(`Bid ${raise} on StockX`, bidUrl(bid))}\n\n### ${link('I Raised My Bid', saved)}\n\n---\n${how.replace('first button', 'first link')}${mention ? `\n\n@${mention}` : ''}`,
  };
}
export async function checkBids(env: Env, saved: SavedBid[], before: BidResults | null, send = sendMail) {
  const bids = saved.filter((b) => !bidProblem(b)).slice(0, maxBids),
    out: BidResults = { checkedAt: new Date().toISOString(), failures: 0, bids: {} };
  let sent = 0;
  for (const bid of bids) {
    const old = before?.bids[bid.id],
      status: BidStatus = old?.of === bidKey(bid) ? { ...old } : { of: bidKey(bid) };
    out.bids[bid.id] = status;
    // After one failure the rest keep what was known; StockX is asked again next time.
    if (out.error) continue;
    try {
      if (!status.variant) Object.assign(status, { problem: undefined, ...(await findShoe(env, bid)) });
      status.at = new Date().toISOString();
      if (status.problem) continue;
      status.high = highestBid(await stockx(env, `/catalog/products/${status.product}/variants/${status.variant}/market-data?currencyCode=USD`));
      status.at = new Date().toISOString();
      const state = bidState(bid, { ...status, at: bid.changed_at });
      if (state !== 'outbid') delete status.told;
      else if (!status.told || status.told.amount !== bid.amount || status.high! > status.told.high) {
        await send(env, { from: env.EMAIL_FROM, ...outbidMessage(bid, status.title!, status.high!, env.APP_URL!, env.ALERTS?.mention) }, `outbid-${bid.id}-${bid.amount}-${status.high}`);
        status.told = { high: status.high!, amount: bid.amount };
        sent++;
      }
    } catch (error) {
      out.error = (error as Error).message;
    }
  }
  if (out.error) out.failures = (before?.failures ?? 0) + 1;
  return { results: out, sent };
}
// A short hiccup isn't worth an email; two hours without an answer is, and then
// once a day.
export const worthTelling = (failures: number) => failures === 2 || (failures > 2 && failures % 24 === 0);
