// One full check of every US shop against the running app: collect prices, then
// email new matches if email is set up. Start the app first with `bun run dev`.
import { shopsFor } from '../src/sources';
const base = process.env.APP_URL ?? 'http://localhost:3000',
  secret = process.env.CRON_SECRET;
if (!secret) throw new Error('CRON_SECRET is missing from .env');
async function post(path: string, body: object = {}) {
  const response = await fetch(new URL(path, base), {
    method: 'POST',
    headers: { Authorization: `Bearer ${secret}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(240000),
  });
  if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
  return (await response.json()) as any;
}
const scan = await post('/api/internal/scan');
for (const r of scan.reports ?? [])
  console.log(`${r.source}: ${r.error ?? (r.products ? `${r.products} shoes, ${r.variants} sizes` : r.status)}`);
// Large shops are read page by page; an interrupted check resumes where it stopped.
await Promise.all(
  shopsFor({ MARKET: 'US' })
    .filter((s) => s.adapter === 'catalogue')
    .map(async (shop) => {
      for (;;) {
        const step = await post('/api/internal/catalogue', { runId: scan.runId, sourceId: shop.id });
        if (step.done) {
          console.log(`${shop.name}: ${step.error ?? (step.skipped ? 'already checked' : `${step.checked ?? 'all'} shoes`)}`);
          return;
        }
        if (step.checked && step.checked % 40 === 0) console.log(`${shop.name}: ${step.checked} shoes so far`);
        await Bun.sleep(Math.min(60000, step.retryAfterMs ?? (step.status === 'busy' ? 5000 : 100)));
      }
    }),
);
const health = (await (await fetch(new URL('/api/health', base))).json()) as { emailReady: boolean };
if (!health.emailReady) console.log('Email is not set up yet, so no alerts were sent.');
else
  for (let page = 0; page < 50; page++) {
    const { plan, delivery } = await post('/api/internal/dispatch', { runId: scan.runId });
    if (delivery.sent) console.log(`Sent ${delivery.sent} email`);
    if (plan.error) throw new Error(plan.error);
    if (delivery.status === 'daily_limit' || (plan.done && !delivery.remaining)) break;
    await Bun.sleep(delivery.sent ? 300 : 5000);
  }
