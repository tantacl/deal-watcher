// Looks at the highest StockX bid for every bid saved in the app and emails you
// when yours was beaten. Runs on GitHub every 30 minutes (see cloud/bids.yml).
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { checkBids, worthTelling } from '../src/bid-check';
import type { BidResults, SavedBid } from '../src/bids';
import type { Env } from '../src/types';
const { BIDS_FILE = '', STATUS_FILE = '', GMAIL_USER, GMAIL_PASS, RESEND_API_KEY, RESEND_TO, STOCKX_ID, STOCKX_SECRET, STOCKX_KEY, STOCKX_REFRESH, GITHUB_REPOSITORY, GITHUB_TOKEN, GITHUB_REPOSITORY_OWNER } = process.env;
const read = <T>(file: string, empty: T): T => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : empty);
if (!STOCKX_ID || !STOCKX_SECRET || !STOCKX_KEY || !STOCKX_REFRESH) {
  console.log('StockX isn’t connected yet; nothing to do.');
  process.exit(0);
}
const env = {
  APP_URL: process.env.APP_URL || 'https://tantacl.github.io/deal-watcher/',
  ALERTS: GITHUB_REPOSITORY && GITHUB_TOKEN ? { repo: GITHUB_REPOSITORY, token: GITHUB_TOKEN, mention: GITHUB_REPOSITORY_OWNER || GITHUB_REPOSITORY.split('/')[0] } : undefined,
  GMAIL: GMAIL_USER && GMAIL_PASS ? { user: GMAIL_USER, pass: GMAIL_PASS } : undefined,
  RESEND_API_KEY: RESEND_TO ? RESEND_API_KEY || undefined : undefined,
  EMAIL_FROM: 'Shoe Deal Watcher <onboarding@resend.dev>',
  INBOX: GMAIL_USER || RESEND_TO || undefined,
  STOCKX: { id: STOCKX_ID, secret: STOCKX_SECRET, key: STOCKX_KEY, refresh: STOCKX_REFRESH },
} as Env;
const { results, sent } = await checkBids(env, read<{ bids: SavedBid[] }>(BIDS_FILE, { bids: [] }).bids, read<BidResults | null>(STATUS_FILE, null));
writeFileSync(STATUS_FILE, JSON.stringify(results));
// Shoes and amounts stay out of the log.
console.log(`${Object.keys(results.bids).length} bids, ${sent} alerts${results.error ? `; stopped early: ${results.error}` : ''}`);
process.exit(worthTelling(results.failures) ? 1 : 0);
