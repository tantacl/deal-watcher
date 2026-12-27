import type { Offer } from './types';
import { discount, money } from './types';
import { colorway } from './colorway';
import { comparableSize, shoeCards, shoeIdentity } from './shoe-identity';
import { sources } from './sources';
import { sizeUnconfirmed } from './store-list';
import { widthLabel } from './us-sizes';
import { repeatAfterDays } from './recommendations';
// An alert as a GitHub issue. GitHub emails it, and its phone app can show it.
// Shop text is data: it must not turn into formatting, links or mentions.
export const text = (s: string) => s.replace(/[&<>@#]/g, (c) => `&#${c.charCodeAt(0)};`).replace(/[\\`*_{}[\]()+!|~]/g, '\\$&').replace(/\s+/g, ' ').trim();
export const link = (label: string, url: string) => `[${text(label)}](<${new URL(url).href.replace(/[<>\s]/g, encodeURIComponent)}>)`;
const shop = (o: Offer) => sources.find((s) => s.id === o.source_id)?.name ?? o.source_id;
export function alertIssue(offers: Offer[], also: Offer[], appUrl: string, mention: string) {
  const cards = shoeCards(offers).map(({ offer, options }) => {
    const lines = options.map((o) => {
      const seen = new Set([colorway(o.colour).toLowerCase()]),
        others = also
          .filter((a) => a.colour && shoeIdentity(a).key === shoeIdentity(o).key && comparableSize(a) === comparableSize(o))
          .sort((a, b) => a.price - b.price)
          .filter((a) => !seen.has(colorway(a.colour).toLowerCase()) && !!seen.add(colorway(a.colour).toLowerCase()));
      return [
        `**${money(o.price, o.currency)}**${o.reference_price ? ` ~~${money(o.reference_price, o.currency)}~~ (${discount(o)}% off)` : ''} at ${link(shop(o), o.url)}`,
        `US ${o.size}${widthLabel(o.width)}${o.colour ? ` · ${text(colorway(o.colour))}` : ''}`,
        ...(sizeUnconfirmed(o.source_id) ? [`Check your size: ${text(shop(o))} doesn’t say which sizes are left.`] : []),
        ...(others.length ? ['', 'Other colors:', ...others.map((a) => `- ${text(colorway(a.colour))}: ${money(a.price, a.currency)} at ${link(shop(a), a.url)}`)] : []),
      ].join('\n');
    });
    const image = /^https:\/\//.test(offer.image) ? `<img src="${new URL(offer.image).href.replace(/["<>]/g, encodeURIComponent)}" width="200" alt="">\n\n` : '';
    return `## ${text(offer.title)}\n\n${image}${lines.join('\n\n')}`;
  });
  return `${cards.join('\n\n')}\n\n---\nPrices exclude shipping and were checked just before this was sent. You hear about a shoe again if its price drops further, or after ${repeatAfterDays} days.\n\n[Open Shoe Deal Watcher](${appUrl}) · @${mention}`;
}
