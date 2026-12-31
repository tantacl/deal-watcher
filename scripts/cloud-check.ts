// One complete check, made to run on GitHub twice a day (see cloud/check.yml).
// It needs no PC and no other service: watches come from the private data
// repository, and results and history are written back to it.
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { currentDeals } from '../src/catalogue';
import { advanceCatalogue } from '../src/catalogue-job';
import { openDatabase } from '../src/local-db';
import { sendMail } from '../src/mailer';
import { groupOffers } from '../src/offer-groups';
import { dispatchDigests, planDigests } from '../src/outbox';
import { readPublicCatalogue } from '../src/public-catalogue';
import { releaseUnsentRecommendations } from '../src/recommendations';
import { asWatch, maxWatches, pack, watchProblem, type Results, type SavedWatch } from '../src/saved';
import { scan } from '../src/scan';
import { browsed } from '../src/store-list';
import { settledPages } from '../src/us-pages';
import { shopsFor } from '../src/sources';
import { anyPrice, freshCutoff, matches, type Env, type Offer, type Watch } from '../src/types';
const need = (name: string) => process.env[name] ?? (console.error(`${name} is missing`), process.exit(1));
const watchesFile = resolve(need('WATCHES_FILE')),
  results = resolve(need('RESULTS_DIR')),
  stateFile = join(results, 'state.sqlite'),
  // Compressed: about 1 MB instead of 7 for a phone to download.
  resultsFile = join(results, 'catalogue.json.gz');
// The saved watches were copied shortly before this script started.
const startedAt = new Date(Date.now() - 60000).toISOString();
mkdirSync(results, { recursive: true });
const previous: Results | null = existsSync(resultsFile) ? JSON.parse(new TextDecoder().decode(Bun.gunzipSync(readFileSync(resultsFile)))) : null;
const asked = join(dirname(watchesFile), 'check-now.json'),
  testOnly = process.env.ON_REQUEST === 'true' && existsSync(asked) && JSON.parse(readFileSync(asked, 'utf8')).test === true;
// "Check Now" can't be used to hammer the shops.
if (process.env.ON_REQUEST === 'true' && !testOnly && previous && Date.now() - Date.parse(previous.checkedAt) < 15 * 60000) {
  console.log('Checked less than 15 minutes ago; nothing to do.');
  process.exit(0);
}
const work = mkdtempSync(join(tmpdir(), 'deal-watcher-'));
if (existsSync(stateFile)) copyFileSync(stateFile, join(work, 'db.sqlite'));
const { sqlite, db: DB } = openDatabase(join(work, 'db.sqlite'));
const { GMAIL_USER, GMAIL_PASS, RESEND_API_KEY, RESEND_TO, EBAY_ID, EBAY_SECRET, STOCKX_ID, STOCKX_SECRET, STOCKX_KEY, STOCKX_REFRESH, GITHUB_REPOSITORY, GITHUB_TOKEN, GITHUB_REPOSITORY_OWNER } = process.env;
const env: Env = {
  DB, MARKET: 'US', OWNER: 'local', SCHEDULED: true, FRESH: true,
  APP_URL: process.env.APP_URL || 'https://tantacl.github.io/deal-watcher/',
  ALERTS: GITHUB_REPOSITORY && GITHUB_TOKEN ? { repo: GITHUB_REPOSITORY, token: GITHUB_TOKEN, mention: GITHUB_REPOSITORY_OWNER || GITHUB_REPOSITORY.split('/')[0] } : undefined,
  GMAIL: GMAIL_USER && GMAIL_PASS ? { user: GMAIL_USER, pass: GMAIL_PASS } : undefined,
  RESEND_API_KEY: RESEND_TO ? RESEND_API_KEY || undefined : undefined,
  EMAIL_FROM: 'Shoe Deal Watcher <onboarding@resend.dev>',
  INBOX: GMAIL_USER || RESEND_TO || undefined,
  EBAY: EBAY_ID && EBAY_SECRET ? { id: EBAY_ID, secret: EBAY_SECRET } : undefined,
  STOCKX: STOCKX_ID && STOCKX_SECRET && STOCKX_KEY && STOCKX_REFRESH ? { id: STOCKX_ID, secret: STOCKX_SECRET, key: STOCKX_KEY, refresh: STOCKX_REFRESH } : undefined,
};
if (testOnly) {
  const text = 'This is a test. Real alerts arrive the same way, with the shoe, price, store and a link.';
  await sendMail(env, { from: env.EMAIL_FROM!, to: ['me'], subject: 'Shoe Deal Watcher test alert', html: `<p>${text}</p>`, text, markdown: `${text}\n\n[Open Shoe Deal Watcher](${env.APP_URL})${env.ALERTS ? ` · @${env.ALERTS.mention}` : ''}` }, crypto.randomUUID());
  console.log('Test alert sent');
  process.exit(0);
}
// Only what later checks need is kept: which alerts went out, and which shops
// asked for a pause. Prices are always read again.
async function forgetLastCheck() {
  for (const { id } of sqlite.query("SELECT id FROM digest_jobs WHERE status IN('queued','sending')").all() as { id: string }[]) await releaseUnsentRecommendations(env, id);
  for (const table of ['digest_jobs', 'product_checks', 'offer_snapshots', 'offers', 'price_history', 'source_runs', 'scan_runs']) sqlite.exec(`DELETE FROM ${table}`);
  sqlite.exec("DELETE FROM app_state WHERE key LIKE 'public:%' OR key LIKE 'crawl:%' OR key LIKE 'source-summary:%'");
  sqlite.exec('UPDATE sources SET live_snapshot_id=NULL');
  sqlite.query('DELETE FROM notifications WHERE created_at<?').run(new Date(Date.now() - 90 * 86400000).toISOString());
}
// Leaving out women's and kids' shoes makes some stores look like they lost half
// their shoes, which would hold their prices back. Their counts start over once.
if (!sqlite.query("SELECT 1 FROM app_state WHERE key='mens-only'").get())
  sqlite.exec("UPDATE sources SET product_count=0; INSERT INTO app_state(key,value) VALUES('mens-only','1')");
function loadWatches() {
  const saved = existsSync(watchesFile) ? (JSON.parse(readFileSync(watchesFile, 'utf8')).watches as SavedWatch[]) : [],
    good = saved.filter((w) => {
      const problem = watchProblem(w);
      if (problem) console.log(`Skipped one saved watch: ${problem}`);
      return !problem;
    }).slice(0, maxWatches).map(asWatch);
  sqlite.transaction(() => {
    const keep = new Set(good.map((w) => w.id));
    for (const { id } of sqlite.query('SELECT id FROM watches').all() as { id: string }[]) if (!keep.has(id)) sqlite.query('DELETE FROM watches WHERE id=?').run(id);
    for (const w of good)
      sqlite.query(`INSERT INTO watches(id,owner_id,email,kind,query,category,fit,size_system,size,width,colour,budget,min_discount,active,created_at,consent_at,unsubscribe_token,email_verified)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,1) ON CONFLICT(id) DO UPDATE SET kind=excluded.kind,query=excluded.query,category=excluded.category,fit=excluded.fit,size=excluded.size,width=excluded.width,budget=excluded.budget,min_discount=excluded.min_discount,active=excluded.active`)
        .run(w.id, w.owner_id, w.email, w.kind, w.query, w.category, w.fit, w.size_system, w.size, w.width ?? '', w.colour, w.budget, w.min_discount, w.active, w.created_at, w.consent_at, w.id);
  })();
  return good.length;
}
async function readPagedShop(runId: string, shop: { id: string; name: string }) {
  for (const stop = Date.now() + 6 * 60000; Date.now() < stop; ) {
    const step = (await advanceCatalogue(env, runId, shop.id)) as { done: boolean; status: string; error?: string | null; checked?: number; retryAfterMs?: number };
    if (step.done) return console.log(`${shop.name}: ${step.error ?? `${step.checked ?? 0} shoes`}`);
    if ((step.retryAfterMs ?? 0) > 90000) return console.log(`${shop.name}: ${step.error ?? 'busy'}; trying again next check`);
    await Bun.sleep(Math.max(100, step.retryAfterMs ?? 0));
  }
  console.log(`${shop.name}: took too long; trying again next check`);
}
let code = 0;
try {
  await forgetLastCheck();
  console.log(`${loadWatches()} saved watches`);
  const { runId, reports = [] } = await scan(env);
  for (const r of reports) console.log(`${r.source}: ${'error' in r && r.error ? r.error : 'products' in r ? `${r.products} shoes, ${r.variants} sizes` : r.status}`);
  await Promise.all(shopsFor(env).filter((s) => s.adapter === 'catalogue').map((shop) => readPagedShop(runId, shop)));
  const { sources } = await readPublicCatalogue(env),
    live = new Set(sources.filter((s) => ['live', 'partial'].includes(s.status)).map((s) => s.id));
  if (!live.size) throw new Error('No shop could be read');
  for (let page = 0; page < 20; page++) {
    const plan = await planDigests(env, runId),
      delivery = await dispatchDigests(env, runId);
    if (delivery.sent) console.log('Alert sent');
    if (plan.error) throw new Error(plan.error);
    if (plan.done && !delivery.remaining) break;
    if (delivery.status === 'daily_limit' || page > 5) {
      const failed = sqlite.query("SELECT error FROM digest_jobs WHERE status='queued' LIMIT 1").get() as { error: string | null } | null;
      throw new Error(`An alert could not be sent: ${failed?.error ?? delivery.status}`);
    }
    await Bun.sleep(3000);
  }
  await writeResults(sources, live);
} catch (error) {
  // A failed run makes GitHub email you, so silence never means "no deals".
  console.error(`Check failed: ${(error as Error).message}`);
  code = 1;
} finally {
  await forgetLastCheck();
  sqlite.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  rmSync(stateFile, { force: true });
  sqlite.query('VACUUM INTO ?').run(stateFile);
  sqlite.close();
  try { rmSync(work, { recursive: true, force: true }); } catch {}
}
async function writeResults(sources: Awaited<ReturnType<typeof readPublicCatalogue>>['sources'], live: Set<string>) {
  // The page shows markdowns, and every color of a watched shoe. Leaving the
  // rest out keeps it quick on a phone.
  const watches = (sqlite.query('SELECT * FROM watches').all() as Watch[]).map((w) => ({ ...w, active: 1, budget: anyPrice, min_discount: 0 })),
    wanted = (await currentDeals(env)).filter((o: Offer) => (o.reference_price ?? 0) > o.price || watches.some((w) => matches(w, o))),
    offers = groupOffers(wanted).map(({ run_id, ...o }: any) => pack(o as Results['offers'][number]));
  for (const s of sources.filter((s) => s.status === 'planned' && s.adapter !== 'marketplace')) {
    const row = sqlite.query('SELECT error,last_attempt FROM sources WHERE id=?').get(s.id) as { error: string | null; last_attempt: string | null } | null;
    if (row?.error) Object.assign(s, { ...row, status: 'error' });
  }
  // Brands read a part at a time keep the other parts' prices for a day.
  for (const s of sources.filter((s) => browsed(s.id) && live.has(s.id))) {
    offers.push(...(previous?.offers ?? []).filter((o) => o.source_id === s.id && !settledPages.has(`${s.id}:${o.product_id}`) && o.checked_at >= freshCutoff()));
  }
  // A shop that couldn't be read keeps its last prices for a day, clearly dated.
  // Marketplace prices may not be kept.
  for (const s of sources) {
    const old = previous?.sources.find((p) => p.id === s.id),
      kept = live.has(s.id) || s.adapter === 'marketplace' ? [] : (previous?.offers ?? []).filter((o) => o.source_id === s.id && o.checked_at >= freshCutoff());
    if (!kept.length) continue;
    offers.push(...kept);
    Object.assign(s, { status: 'cached', last_success: old?.last_success ?? null, product_count: old?.product_count ?? 0 });
  }
  const out: Results = {
    startedAt,
    checkedAt: new Date().toISOString(),
    offers,
    sources: sources.map(({ id, name, url, adapter, status, last_success, last_attempt, product_count, error, label }) => ({ id, name, url, adapter, status, last_success, last_attempt, product_count, error, label })),
  };
  writeFileSync(resultsFile, Bun.gzipSync(JSON.stringify(out), { level: 9 }));
  console.log(`Saved ${offers.length} colorways in stock`);
}
process.exit(code);
