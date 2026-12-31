// The whole page. It reads and writes one private GitHub repository through
// GitHub's own interface; there is no other server.
import { anyPrice, discount, freshCutoff, isRunning, isType, matches, money, type Offer } from '../src/types';
import { asWatch, inSize, maxWatches, twoPerColorway, urlFor, watchTitle, watchProblem, type Group, type Results, type SavedWatch, type Settings } from '../src/saved';
import { bidKey, bidProblem, bidState, bidUrl, maxBids, nextBid, slugTitle, stockxLink, type BidResults, type SavedBid } from '../src/bids';
import { colorway } from '../src/colorway';
import { expectedCheck, setTimeZone } from '../src/schedule';
import { shoeIdentity } from '../src/shoe-identity';
import { browsed, sizeUnconfirmed } from '../src/store-list';
import { widthLabel } from '../src/us-sizes';
const repo = 'tantacl/deal-watcher-data',
  tokenKey = 'deal-watcher-token',
  copyKey = 'deal-watcher-copy';
setTimeZone('America/New_York');
const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector<T>(s)!;
const $$ = <T extends HTMLElement = HTMLElement>(s: string) => [...document.querySelectorAll<T>(s)];
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const href = (url: string) => (/^https:\/\//.test(url) ? esc(url) : '#');
// The same colorway's photo from another store stands in when a store has none.
const shoeKeys = new WeakMap<Offer, string>();
const shoeKey = (o: Offer) => { let key = shoeKeys.get(o); if (key === undefined) shoeKeys.set(o, (key = shoeIdentity(o).key)); return key; };
const colorKey = (o: Offer) => `${shoeKey(o)}|${colorway(o.colour).toLowerCase()}`;
const photos = new Map<string, string>();
let photosOf: Results | null = null;
function photoOf(o: Offer) {
  if (/^https:\/\//.test(o.image)) return o.image;
  if (photosOf !== results) {
    photos.clear();
    for (const x of results?.offers ?? []) if (x.colour && /^https:\/\//.test(x.image) && !photos.has(colorKey(x))) photos.set(colorKey(x), x.image);
    photosOf = results;
  }
  return (o.colour && photos.get(colorKey(o))) || '';
}
// Shopify can send a small copy, which keeps long lists quick on a phone.
function picture(o: Offer, width: number, extra = '') {
  let src = photoOf(o);
  if (src.startsWith('https://cdn.shopify.com/')) { const url = new URL(src); url.searchParams.set('width', String(width)); src = url.href; }
  return `<div class="photo">${extra}${src ? `<img src="${esc(src)}" alt="" loading="lazy" decoding="async">` : '<small>No photo</small>'}</div>`;
}
const types: Record<string, string> = { any: 'Any shoe', running: 'Any running shoe', basketball: 'Any basketball shoe', casual: 'Any casual shoe', boots: 'Any boot', sandals: 'Any sandal, slide or clog', daily: 'Any everyday running shoe', stability: 'Any stability shoe', race: 'Any racing shoe', trail: 'Any trail shoe' };
const saved = (key: string) => { try { return localStorage.getItem(key); } catch { return null; } };
const save = (key: string, value: string | null) => { try { value === null ? localStorage.removeItem(key) : localStorage.setItem(key, value); } catch {} };
let token = saved(tokenKey) ?? '',
  watches: SavedWatch[] = [],
  settings: Settings = {},
  bids: SavedBid[] = [],
  bidResults: BidResults | null = null,
  editingBid: SavedBid | null = null,
  results: Results | null = null,
  loaded = false,
  loadProblem = '',
  shown = 24,
  editing: SavedWatch | null = null,
  waitingSince = 0;

// ---------- GitHub ----------
class GitHubError extends Error { constructor(message: string, readonly auth = false) { super(message); } }
async function github(path: string, options: RequestInit = {}, raw = false) {
  let response: Response;
  try {
    response = await fetch(`https://api.github.com/repos/${repo}${path}`, {
      cache: 'no-cache', signal: AbortSignal.timeout(30000), ...options,
      headers: { Accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json', Authorization: `Bearer ${token}`, 'X-GitHub-Api-Version': '2022-11-28' },
    });
  } catch { throw new GitHubError('Can’t reach GitHub. Check your internet connection and try again.'); }
  if (response.ok || [404, 409, 422].includes(response.status)) return response;
  if (response.status === 401) throw new GitHubError('GitHub didn’t accept the token. It may have expired: create a new one and paste it here.', true);
  if (response.headers.get('x-ratelimit-remaining') === '0') throw new GitHubError('GitHub’s hourly limit was reached. Please try again later.');
  if (response.status === 403) throw new GitHubError(`The token isn’t allowed to do that. It needs Contents set to “Read and write” for ${repo}.`, true);
  throw new GitHubError(`GitHub had a problem (${response.status}). Please try again.`);
}
const encode = (text: string) => btoa(Array.from(new TextEncoder().encode(text), (b) => String.fromCharCode(b)).join(''));
const decode = (text: string) => new TextDecoder().decode(Uint8Array.from(atob(text.replace(/\s/g, '')), (c) => c.charCodeAt(0)));
async function readFile<T>(name: string, empty: T): Promise<{ sha?: string; value: T }> {
  const response = await github(`/contents/data/${name}.json`);
  if (response.status === 404) return { value: empty };
  if (!response.ok) throw new GitHubError('GitHub couldn’t read your saved data. Please try again.');
  const file = (await response.json()) as { sha: string; content: string };
  return { sha: file.sha, value: JSON.parse(decode(file.content)) as T };
}
// Always changes the newest copy, so an edit on one device never undoes one
// made on another. If both save at the same moment, it reads again and retries.
async function change<T>(name: string, empty: T, message: string, edit: (value: T) => T): Promise<T> {
  for (let attempt = 0; attempt < 4; attempt++) {
    const { sha, value } = await readFile(name, empty),
      next = edit(value);
    const response = await github(`/contents/data/${name}.json`, { method: 'PUT', body: JSON.stringify({ message, content: encode(JSON.stringify(next, null, 1) + '\n'), ...(sha ? { sha } : {}) }) });
    if (response.ok) return next;
    if (response.status === 404) throw new GitHubError(`The token can’t save to ${repo}. It needs Contents set to “Read and write”.`, true);
    await new Promise((done) => setTimeout(done, 400 * (attempt + 1)));
  }
  throw new GitHubError('Another device is saving at the same time. Please try again.');
}
const readBidResults = async () => {
  const response = await github('/contents/status.json?ref=bids', {}, true);
  return response.ok ? ((await response.json()) as BidResults) : null;
};
const unzip = async (bytes: ArrayBuffer) => (await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).json()) as Results;
const readResults = async () => {
  const response = await github('/contents/catalogue.json.gz?ref=results', {}, true);
  if (!response.ok) return null;
  const bytes = await response.arrayBuffer(), value = await unzip(bytes);
  if (value.checkedAt !== storedCheck) { storedCheck = value.checkedAt; storage((s) => s.put(storedPrices, new Response(bytes))); }
  return value;
};
// The last prices stay on this device, so they show at once the next time.
const storedPrices = './prices';
let storedCheck = '';
const storage = async <T>(use: (s: Cache) => Promise<T>) => { try { return await use(await caches.open('deal-watcher')); } catch { return undefined; } };
async function showStoredPrices() {
  const kept = await storage((s) => s.match(storedPrices)), value = kept && (await unzip(await kept.arrayBuffer()).catch(() => null));
  if (!value || results) return;
  results = value;
  storedCheck = value.checkedAt;
  render();
}
// Counts changes made here, so an answer already on its way can't undo them.
const edits = { watches: 0, bids: 0, settings: 0 };
async function load() {
  const before = { ...edits };
  const access = await github('');
  if (access.status === 404) throw new GitHubError(`The token can’t open ${repo}. Check that you picked that repository when creating it.`, true);
  const [w, s, r, b, br] = await Promise.all([readFile('watches', { watches: [] as SavedWatch[] }), readFile<Settings>('settings', {}), readResults(), readFile('bids', { bids: [] as SavedBid[] }), readBidResults()]);
  if (edits.watches === before.watches) watches = w.value.watches;
  if (edits.bids === before.bids) bids = b.value.bids;
  bidResults = br;
  if (edits.settings === before.settings && !savingFilters) settings = s.value;
  if (r) results = r;
  loaded = true;
  loadProblem = '';
  keepCopy();
  render();
  followLink();
}
// Shown while GitHub answers, or when there's no connection.
const keepCopy = () => save(copyKey, JSON.stringify({ watches, settings, bids }));

// ---------- Showing things ----------
// Why there are no prices to show, when that isn't about the shoe.
const noPrices = () => results && results.checkedAt >= freshCutoff() ? '' : !loaded ? (loadProblem ? 'Prices couldn’t be loaded.' : 'Loading prices…') : results ? 'The last prices are more than a day old, so they aren’t shown.' : 'No check has finished yet.';
const checkWait = () => (results ? Math.max(0, Math.ceil(15 - (Date.now() - Date.parse(results.checkedAt)) / 60000)) : 0);
const inMinutes = (n: number) => `${n} ${n === 1 ? 'minute' : 'minutes'}`;
const whenLookedUp = () => `Not looked up at every store yet. ${waitingSince ? 'The next check looks for it.' : checkWait() ? `You can tap Check Now in ${inMinutes(checkWait())}, or wait for the next check.` : 'Tap Check Now, or wait for the next check.'}`;
const storeName = (id: string) => results?.sources.find((s) => s.id === id)?.name ?? id;
function ago(time: string) {
  const minutes = Math.max(0, Math.round((Date.now() - Date.parse(time)) / 60000));
  const say = (n: number, unit: string) => `${n} ${unit}${n === 1 ? '' : 's'} ago`;
  return minutes < 1 ? 'just now' : minutes < 60 ? say(minutes, 'minute') : minutes < 2880 ? say(Math.floor(minutes / 60), 'hour') : say(Math.floor(minutes / 1440), 'day');
}
const terms = (w: SavedWatch) => [w.budget < anyPrice ? `${money(w.budget, 'USD')} or less` : '', w.min_discount ? `${w.min_discount}% off or more` : ''].filter(Boolean).join(' and ');
const nameOf = (w: SavedWatch) => (w.kind === 'category' ? types[w.category] : watchTitle(w.query));
const shoeTitle = (o: Offer) => o.title.replace(/\b(?:men[’']?s|women[’']?s)\b/gi, '').replace(/\s+(?:(?:road\s+)?running\s+)?shoes?$/i, '').replace(/\s+/g, ' ').replace(/[\s–-]+$/, '').trim();
// The two best prices for each color in the watch's size; `good` ones meet its terms.
function findings(w: SavedWatch) {
  const watch = { ...asWatch(w), active: 1 };
  const found = inSize(results?.offers ?? [], w.size)
    .filter((o) => matches({ ...watch, budget: anyPrice, min_discount: 0 }, o))
    .map((o) => ({ o, good: matches(watch, o) }))
    .sort((a, b) => Number(b.good) - Number(a.good) || a.o.price - b.o.price);
  return twoPerColorway(found, (f) => f.o);
}
const priceLine = (o: Offer) => `${money(o.price, o.currency)}${o.reference_price && discount(o) ? ` <del>${money(o.reference_price, o.currency)}</del>` : ''}`;
const offerRow = ({ o, good }: { o: Offer; good: boolean }, title: boolean) =>
  `<a class="offer" href="${href(o.url)}" target="_blank" rel="noopener noreferrer">${picture(o, 180)}<span>${title || !o.colour ? esc(shoeTitle(o)) : esc(colorway(o.colour)).replaceAll('/', '/<wbr>')}<small>${esc(storeName(o.source_id))}${title && o.colour ? ` · ${esc(colorway(o.colour))}` : ''}${good ? ' · meets your price' : ''}${sizeUnconfirmed(o.source_id) ? ' · check your size' : ''}</small></span><b>${money(o.price, o.currency)}</b></a>`;
const mostRows = 40;
function renderWatches() {
  const open = new Set($$('#watches details[open]').map((d) => d.dataset.id));
  $('#watches').innerHTML = watches.length
    ? watches.map((w) => {
        const found = findings(w), best = found[0], count = found.filter((f) => f.good).length, several = w.kind !== 'model';
        const tag = !w.active ? '<span class="tag warn">Paused</span>' : count ? `<span class="tag good">${count} ${count === 1 ? 'deal' : 'deals'}</span>` : '<span class="tag">Watching</span>';
        return `<article class="card"><div class="watch-top"><h3>${esc(nameOf(w))}</h3>${tag}</div>
<p class="soft">US ${esc(w.size)}${esc(w.width ? widthLabel(w.width) : ', any width')} · ${esc(terms(w))}</p>
${best ? `<div class="best">${picture(best.o, 260)}<div><p class="big">${priceLine(best.o)}</p><p class="soft">${best.good ? 'Best deal' : 'Lowest now'}, ${esc(storeName(best.o.source_id))}${sizeUnconfirmed(best.o.source_id) ? ', check your size' : ''}${best.o.colour ? `<br>${esc(colorway(best.o.colour))}` : ''}</p></div></div>` : `<div class="best none">${!loaded ? `<p class="soft">${loadProblem ? 'New prices couldn’t be loaded.' : 'Loading prices…'}</p>` : results && w.created_at > (results.startedAt ?? results.checkedAt) ? `<p class="soft" data-waiting>${whenLookedUp()}</p>` : `<p class="soft">${noPrices() || 'Not in stock in this size at the last check.'}</p>`}</div>`}
<div class="actions"><button data-edit="${esc(w.id)}">Edit</button><button data-pause="${esc(w.id)}">${w.active ? 'Pause' : 'Resume'}</button><button class="danger" data-remove="${esc(w.id)}">Remove</button></div>
<div class="list">${best ? `<details data-id="${esc(w.id)}"${open.has(w.id) ? ' open' : ''}><summary>${found.length === 1 ? 'See the Color in Stock' : `See the ${Math.min(found.length, mostRows)} Best Prices`}</summary>${found.slice(0, mostRows).map((f) => offerRow(f, several)).join('')}</details>` : ''}</div></article>`;
      }).join('')
    : !loaded ? `<div class="empty"><p>${loadProblem ? 'Your watches couldn’t be loaded.' : 'Loading your watches…'}</p></div>` : `<div class="empty"><p>Nothing is being watched yet.</p><button data-action="add">Add a Watch</button></div>`;
}
const usd = (cents: number) => money(cents, 'USD');
const bidName = (b: SavedBid) => { const s = bidResults?.bids[b.id]; return (s?.of === bidKey(b) && s.title) || slugTitle(b.slug); };
const stockxReady = () => { const s = results?.sources.find((x) => x.id === 'stockx'); return !!bidResults || (!!s && s.status !== 'planned'); };
function renderBids() {
  const quiet = bidResults && Date.now() - Date.parse(bidResults.checkedAt) > 3 * 3600000;
  $('#bids-note').textContent = !results && !bidResults ? '' : !stockxReady() ? 'Bids are checked every hour once StockX is connected. You can already add them.' : !bidResults ? 'The first check hasn’t finished yet.' : bidResults.error ? `StockX couldn’t be checked ${ago(bidResults.checkedAt)}. It’s tried again every hour.` : `Checked ${ago(bidResults.checkedAt)}${quiet ? '. The latest check is late: see Recent Checks in Settings.' : ', about every hour.'}`;
  $('#bids').innerHTML = bids.length
    ? bids.map((b) => {
        const s = bidResults?.bids[b.id], state = bidState(b, s), high = s?.high ?? 0, raise = usd(nextBid(high));
        const [label, tone] = { waiting: [loaded ? 'Not checked yet' : loadProblem ? 'Not loaded' : 'Loading…', ''], problem: ['Needs a look', 'warn'], outbid: ['Outbid', 'warn'], top: ['Highest bid', 'good'], lower: ['Check on StockX', 'warn'] }[state];
        const why = state === 'problem' ? s!.problem! : state === 'lower' ? `StockX’s highest bid is ${high ? `only ${usd(high)}` : 'empty'}. Yours may have ended or been accepted, or it doesn’t show yet.` : '';
        return `<article class="card"><div class="watch-top"><h3>${esc(bidName(b))}</h3><span class="tag ${tone}">${label}</span></div>
<p class="soft">US ${esc(b.size)}</p>
<dl class="amounts"><div><dt>Your bid</dt><dd>${usd(b.amount)}</dd></div>${state === 'outbid' || state === 'top' ? `<div><dt>Highest bid</dt><dd>${usd(high)}</dd></div>` : ''}</dl>${why ? `<p class="soft">${esc(why)}</p>` : ''}
${state === 'outbid' ? `<div class="actions"><a class="button primary" href="${href(bidUrl(b))}" target="_blank" rel="noopener noreferrer">Bid ${raise} on StockX</a><button data-raise="${esc(b.id)}">I Raised My Bid</button></div>` : ''}
<div class="actions"><button data-edit-bid="${esc(b.id)}">Edit</button>${state === 'outbid' ? '' : `<a class="button" href="${href(bidUrl(b))}" target="_blank" rel="noopener noreferrer">View</a>`}<button class="danger" data-remove-bid="${esc(b.id)}">Remove</button></div></article>`;
      }).join('')
    : '<div class="empty"><p>No bids yet.</p><button data-action="add-bid">Add a Bid</button></div>';
}
const filterIds = ['search', 'size', 'max', 'type', 'store', 'brand', 'sort'] as const;
const startWith = { search: '', size: '11', max: '', type: 'daily', store: 'any', brand: 'any', sort: 'discount' };
type Field = HTMLInputElement | HTMLSelectElement;
const field = (id: string) => $<Field>(`#f-${id}`);
// Two lists make up one type: the second narrows down running shoes.
const typeIn = (list: Field, run: Field) => (list.value === 'running' ? run.value : list.value);
function setType(list: Field, run: Field, type: string) {
  list.value = isRunning(type) ? 'running' : type;
  if (!list.value) list.value = 'any';
  run.value = isRunning(type) ? type : 'running';
  run.closest('label')!.hidden = list.value !== 'running';
}
const filterValue = (id: string) => (id === 'type' ? typeIn(field('type'), field('run')) : field(id).value);
function setFilter(id: string, value: string) {
  const el = field(id);
  if (id === 'type') return setType(el, field('run'), value);
  el.value = value;
  if (el instanceof HTMLSelectElement && el.selectedIndex < 0) el.selectedIndex = 0;
}
let dealsShown = '';
function renderDeals() {
  const [search, size, max, type, store, brand, sort] = filterIds.map(filterValue), most = Number(max) > 0 ? Number(max) * 100 : Infinity, all = new Set<string>();
  const words = search.toLowerCase().match(/[a-z0-9]+/g) ?? [],
    cutoff = freshCutoff(),
    cards = new Map<string, Group[]>();
  for (const o of results?.offers ?? []) {
    if (o.discount < 1 || o.checked_at < cutoff || (size !== 'any' && !o.sizes.includes(size))) continue;
    const key = shoeKey(o);
    all.add(key);
    if (o.price > most || (store !== 'any' && o.source_id !== store) || (brand !== 'any' && o.brand !== brand) || !isType(type, o.category)) continue;
    const text = `${o.brand} ${o.title}`.toLowerCase();
    if (!words.every((w) => text.includes(w))) continue;
    cards.has(key) ? cards.get(key)!.push(o) : cards.set(key, [o]);
  }
  const list = [...cards.values()].map((group) => twoPerColorway(group.sort((a, b) => a.price - b.price), (o) => o));
  list.sort(([a], [b]) => (sort === 'price' ? a.price - b.price : b.discount - a.discount || a.price - b.price));
  const count = (n: number) => n.toLocaleString('en-US'), hidden = ['store', 'brand'].filter((id) => filterValue(id) !== 'any').length;
  $('#deal-count').textContent = !all.size ? '' : `${list.length < all.size ? `${count(list.length)} of ` : ''}${count(all.size)} ${all.size === 1 ? 'shoe' : 'shoes'}`;
  $('#more-filters summary').textContent = `More Filters${hidden ? ` (${hidden} on)` : ''}`;
  const html = list.length
    ? list.slice(0, shown).map(([o, ...others]) => {
        const link = (g: Group) => (size !== 'any' ? urlFor(g, size) : g.url);
        const sizes = size !== 'any' ? `US ${size}` : `US ${o.sizes.slice(0, 7).join(', ')}${o.sizes.length > 7 ? ` and ${o.sizes.length - 7} more` : ''}`;
        return `<article class="card deal">${picture(o, 720, `<span class="tag">${o.discount}% off</span>`)}<div class="deal-body"><h3>${esc(shoeTitle(o))}</h3><p class="soft">${esc(sizes)}${esc(widthLabel(o.width))}</p><p class="big">${priceLine(o)}</p><p class="soft">${esc(storeName(o.source_id))}${o.colour ? ` · ${esc(colorway(o.colour))}` : ''}</p>${sizeUnconfirmed(o.source_id) ? `<p class="soft">${esc(storeName(o.source_id))} doesn’t say which sizes are left.</p>` : ''}${others.length ? `<details><summary>${others.length} More ${others.length === 1 ? 'Price' : 'Prices'}</summary>${others.slice(0, 20).map((g) => offerRow({ o: { ...g, url: link(g) }, good: false }, false)).join('')}</details>` : ''}<div class="actions"><button data-watch-offer="${esc(o.id)}">Watch</button><a class="button primary" href="${href(link(o))}" target="_blank" rel="noopener noreferrer">Shop</a></div></div></article>`;
      }).join('')
    : `<div class="empty"><p>${noPrices() || 'No deals match these filters.'}</p>${noPrices() ? '' : '<button data-action="clear">Clear the Filters</button>'}</div>`;
  // Left alone when nothing changed, so opened lists stay open.
  if (html !== dealsShown) $('#deals').innerHTML = dealsShown = html;
  $('#more').hidden = list.length <= shown;
}
function renderStores() {
  const labels: Record<string, [string, string]> = { live: ['Checked', 'good'], partial: ['Checked', 'good'], cached: ['Showing earlier prices', 'warn'], planned: ['Not connected', ''], error: ['Couldn’t be checked', 'warn'] };
  // Stores with a problem first, then A to Z.
  const trouble = (s: Results['sources'][number]) => Number(!['live', 'partial'].includes(s.status));
  $('#stores').innerHTML = [...(results?.sources ?? [])].sort((a, b) => trouble(b) - trouble(a) || a.name.localeCompare(b.name)).map((s) => {
    const [label, tone] = (s.status !== 'planned' || s.adapter === 'marketplace' ? labels[s.status] : null) ?? ['Not checked yet', ''];
    const why = s.adapter === 'marketplace' && s.status === 'planned' ? `Waiting for your ${s.name} keys. See Settings.` : s.error?.includes('paused:') ? 'The store asked us to slow down. It’s tried again at a later check.' : /pages couldn’t be read/.test(s.error ?? '') ? 'Its shoe pages couldn’t be read. They’re tried again at the next check.' : s.status === 'error' || s.status === 'cached' ? 'The store didn’t answer properly. It’s tried again at the next check.' : s.id === 'rwus' ? (s.product_count ? 'Its sale section is searched for shoes you watch.' : 'None of your watched shoes is on sale here at your price.') : browsed(s.id) ? `Shoes you watch are looked up at every check, and its other men’s shoes in turn.${sizeUnconfirmed(s.id) ? ' It doesn’t say which sizes are left, so check yours before you buy.' : ''}` : s.id === 'fleetfeet' || s.adapter === 'pages' ? (s.product_count ? 'Only shoes you watch by name are looked up here.' : 'It doesn’t have any shoe you watch by name right now.') : s.adapter === 'marketplace' ? 'New, with authentication, at or under your price.' : '';
    return `<article class="card"><div class="watch-top"><h3>${esc(s.name)}</h3><span class="tag ${tone}">${label}</span></div>${s.last_success ? `<p class="soft">${s.product_count ? `${s.product_count} ${s.product_count === 1 ? 'shoe' : 'shoes'}, checked` : s.status === 'error' ? 'Last checked' : 'Checked'} ${esc(ago(s.last_success))}</p>` : ''}${why ? `<p class="soft">${esc(why)}</p>` : ''}<p class="links"><a href="${href(s.url)}" target="_blank" rel="noopener noreferrer">Visit ${esc(s.name)}</a></p></article>`;
  }).join('') || `<div class="empty"><p>${noPrices()}</p></div>`;
}
function renderStatus() {
  const next = results ? expectedCheck(results.checkedAt) : null, busy = !!waitingSince;
  const part = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-US', options).format(next!);
  const late = results && Date.now() - Date.parse(results.checkedAt) > 16 * 3600000;
  $('#status').textContent = busy ? 'Checking every store. This takes about five minutes.' : !results ? (loaded ? 'No check has finished yet.' : loadProblem || 'Loading…') : !loaded ? `Checked ${ago(results.checkedAt)}. ${loadProblem ? 'New prices couldn’t be loaded.' : 'Updating…'}` : late ? `Last checked ${ago(results.checkedAt)}. The latest check is late: see Recent Checks in Settings.` : `Checked ${ago(results.checkedAt)}${!next ? '' : next.getTime() < Date.now() ? '. The next check should start soon.' : `. Next: ${part({ weekday: 'short' })} around ${part({ hour: 'numeric' })}`}`;
  for (const line of $$('[data-waiting]')) line.textContent = whenLookedUp();
  $<HTMLButtonElement>('#check-now').disabled = busy || !loaded;
}
// Suggestions follow what is typed; there are far too many shoes to list at once.
let names: string[] = [];
function suggest() {
  const words = input('model').value.toLowerCase().split(/\s+/).filter(Boolean);
  $('#names').innerHTML = words.join('').length < 2 ? '' : names.filter((n) => words.every((w) => n.toLowerCase().includes(w))).slice(0, 25).map((t) => `<option value="${esc(t)}"></option>`).join('');
}
function fillLists() {
  const brands = [...new Set((results?.offers ?? []).map((o) => o.brand))].filter(Boolean).sort((a, b) => a.localeCompare(b)),
    options = (list: [string, string][]) => list.map(([v, t]) => `<option value="${esc(v)}">${esc(t)}</option>`).join('');
  field('brand').innerHTML = '<option value="any">Any brand</option>' + options(brands.map((b) => [b, b]));
  field('store').innerHTML = '<option value="any">All stores</option>' + options((results?.sources ?? []).filter((s) => s.status !== 'planned').map((s): [string, string] => [s.id, s.name]).sort((a, b) => a[1].localeCompare(b[1])));
  $('#watch-form [name=brand]').innerHTML = options(brands.map((b) => [b, b]));
  names = [...new Map((results?.offers ?? []).map((o): [string, string] => { const t = shoeTitle(o).replace(/[\s-]+$/, ''), full = t.toLowerCase().startsWith(o.brand.toLowerCase()) ? t : `${o.brand} ${t}`; return [full.toLowerCase(), full]; })).values()].sort((a, b) => a.length - b.length);
  for (const id of filterIds) {
    if (document.activeElement === field(id) || (id === 'type' && document.activeElement === field('run'))) continue;
    setFilter(id, settings.filters?.[id] ?? startWith[id]);
  }
}
function render() { fillLists(); renderStatus(); renderWatches(); renderDeals(); renderBids(); renderStores(); }
// Each tab has its own address, so Back returns to the last one and refreshing
// stays put. The slash keeps the browser from scrolling to a part of the page.
const tabs = ['watches', 'deals', 'bids', 'stores', 'settings'];
const tabInAddress = () => { const tab = location.hash.replace(/^#\//, ''); return tabs.includes(tab) ? tab : 'watches'; };
const scrolled: Record<string, number> = {};
let tabShown = 'watches';
history.scrollRestoration = 'manual';
function show(tab: string) {
  if (tab !== tabInAddress()) history.pushState(null, '', `#/${tab}`);
  showTab(tab, 0);
}
function showTab(tab: string, top = scrolled[tab] ?? 0) {
  scrolled[tabShown] = scrollY;
  tabShown = tab;
  for (const b of $$('#nav button')) b.dataset.tab === tab ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current');
  for (const name of tabs) $(`#tab-${name}`).hidden = name !== tab;
  scrollTo(0, top);
}
let toastTimer = 0;
function toast(text: string) {
  clearTimeout(toastTimer);
  $('#toast').textContent = text;
  $('#toast').hidden = false;
  toastTimer = window.setTimeout(() => ($('#toast').hidden = true), 5000);
}
function connected(on: boolean) { $('#connect').hidden = on; $('#app').hidden = !on; $('#nav').hidden = !on; }
function failed(error: unknown) {
  const e = error as GitHubError;
  if (e.auth) { connected(false); $('#connect-error').textContent = e.message; closeDialogs(); }
  else toast(e.message);
}

function couldNotLoad(error: unknown) {
  if (!loaded) { loadProblem = (error as Error).message; render(); }
  failed(error);
}

// ---------- Changing things ----------
async function changeWatches(message: string, edit: (list: SavedWatch[]) => SavedWatch[]) {
  watches = (await change('watches', { watches: [] as SavedWatch[] }, message, (v) => ({ watches: edit(v.watches) }))).watches;
  edits.watches++;
  keepCopy();
  renderWatches();
}
async function changeBids(message: string, edit: (list: SavedBid[]) => SavedBid[]) {
  bids = (await change('bids', { bids: [] as SavedBid[] }, message, (v) => ({ bids: edit(v.bids) }))).bids;
  edits.bids++;
  keepCopy();
  renderBids();
}
const bidForm = $<HTMLFormElement>('#bid-form');
const bidInput = (name: string) => bidForm.elements.namedItem(name) as HTMLInputElement | HTMLSelectElement;
function openBid(b: SavedBid | null, amount = b?.amount) {
  editingBid = b;
  $('#bid-title').textContent = !b ? 'Add a bid' : amount === b.amount ? 'Edit the bid' : 'Save your new bid';
  $('#bid-error').textContent = '';
  bidInput('link').value = b ? `https://stockx.com/${b.slug}` : '';
  bidInput('size').value = b?.size ?? '11';
  bidInput('amount').value = amount ? String(amount / 100) : '';
  $<HTMLDialogElement>('#bid-dialog').showModal();
  if (b) bidInput('amount').focus();
}
const raiseBid = (b: SavedBid) => openBid(b, Math.max(b.amount, nextBid(bidResults?.bids[b.id]?.high ?? 0)));
// The size comes along when the link was copied with one selected.
bidInput('link').addEventListener('input', () => { const size = stockxLink(bidInput('link').value)?.size; if (size) bidInput('size').value = size; });
bidForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = bidForm.querySelector<HTMLButtonElement>('[type=submit]')!, isNew = !editingBid,
    b: SavedBid = { id: editingBid?.id ?? crypto.randomUUID(), slug: stockxLink(bidInput('link').value)?.slug ?? '', fit: 'men', size: bidInput('size').value, amount: Math.round(Number(bidInput('amount').value) * 100), changed_at: new Date().toISOString() };
  const problem = bidProblem(b) ?? (bids.some((x) => x.id !== b.id && bidKey(x) === bidKey(b)) ? 'This shoe and size is already on your list. Edit that bid instead.' : isNew && bids.length >= maxBids ? `You can keep up to ${maxBids} bids. Remove one first.` : null);
  $('#bid-error').textContent = problem ?? '';
  if (problem) return;
  button.disabled = true;
  try {
    await changeBids(isNew ? 'Add a bid' : 'Change a bid', (list) => (list.some((x) => x.id === b.id) ? list.map((x) => (x.id === b.id ? b : x)) : [...list, b]));
    $<HTMLDialogElement>('#bid-dialog').close();
    show('bids');
    toast(stockxReady() ? 'Saved. It’s compared with the highest bid in a minute or two.' : 'Saved. Checks start once StockX is connected.');
  } catch (e) { $('#bid-error').textContent = (e as Error).message; if ((e as GitHubError).auth) failed(e); }
  finally { button.disabled = false; }
});
// "I Raised My Bid" in an email opens the page with the new amount filled in.
function followLink() {
  const raise = location.hash.match(/^#raise=([\w-]{1,64})$/)?.[1];
  if (!raise || !loaded) return;
  history.replaceState(null, '', '#/bids');
  closeDialogs();
  showTab('bids', 0);
  const b = bids.find((x) => x.id === raise);
  b ? raiseBid(b) : toast('That bid is no longer on your list.');
}
const closeDialogs = () => { for (const d of $$<HTMLDialogElement>('dialog[open]')) d.close(); };
addEventListener('hashchange', () => {
  if (location.hash.startsWith('#raise=')) return followLink();
  closeDialogs();
  showTab(tabInAddress());
});
let savingFilters = 0;
function filtersChanged() {
  shown = 24;
  renderDeals();
  const filters = Object.fromEntries(filterIds.map((id) => [id, filterValue(id)]));
  edits.settings++;
  settings = { ...settings, filters };
  keepCopy();
  clearTimeout(savingFilters);
  savingFilters = window.setTimeout(async () => {
    try { settings = await change<Settings>('settings', {}, 'Save deal filters', (v) => ({ ...v, filters: { ...v.filters, ...filters } })); } catch (e) { failed(e); }
    savingFilters = 0;
  }, 1500);
}
const form = $<HTMLFormElement>('#watch-form');
const input = (name: string) => form.elements.namedItem(name) as HTMLInputElement | HTMLSelectElement;
function kindChanged() { const kind = input('kind').value; $('#w-model').hidden = kind !== 'model'; $('#w-brand').hidden = kind !== 'brand'; $('#w-type').hidden = kind !== 'category'; $('#watch-now').hidden = kind !== 'model' || !$('#watch-now').textContent; }
function openForm(w: Partial<SavedWatch>, existing: SavedWatch | null, note = '') {
  editing = existing;
  const last = watches.at(-1);
  $('#watch-title').textContent = existing ? 'Edit the watch' : 'Add a watch';
  $('#watch-error').textContent = '';
  $('#watch-now').textContent = note;
  input('kind').value = w.kind ?? 'model';
  input('model').value = w.kind === 'brand' ? '' : (w.query ?? '');
  if (w.kind === 'brand' && w.query) input('brand').value = w.query;
  setType(input('category'), input('run'), w.category ?? 'any');
  input('size').value = w.size ?? last?.size ?? '11';
  input('width').value = w.width ?? last?.width ?? 'standard';
  input('budget').value = w.budget && w.budget < anyPrice ? String(w.budget / 100) : '';
  input('min_discount').value = w.min_discount ? String(w.min_discount) : '';
  kindChanged();
  $<HTMLDialogElement>('#watch-dialog').showModal();
}
input('model').addEventListener('input', suggest);
form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const kind = input('kind').value, budget = input('budget').value.trim(), button = form.querySelector<HTMLButtonElement>('[type=submit]')!;
  const w: SavedWatch = {
    id: editing?.id ?? crypto.randomUUID(), kind, query: kind === 'model' ? input('model').value.trim().replace(/\s+/g, ' ') : kind === 'brand' ? input('brand').value : '', category: kind === 'category' ? typeIn(input('category'), input('run')) : 'any',
    fit: 'men', size: input('size').value, width: input('width').value, budget: budget ? Math.round(Number(budget) * 100) : anyPrice, min_discount: Number(input('min_discount').value || 0), active: editing?.active ?? 1, created_at: editing?.created_at ?? new Date().toISOString(),
  };
  // Watching a different shoe or size starts over: it hasn't been looked up yet.
  if (editing && (['kind', 'query', 'category', 'fit', 'size', 'width'] as const).some((k) => editing![k] !== w[k])) w.created_at = new Date().toISOString();
  const problem = watchProblem(w) ?? (!editing && watches.length >= maxWatches ? `You can keep up to ${maxWatches} watches. Remove one first.` : null);
  $('#watch-error').textContent = problem ?? '';
  if (problem) return;
  button.disabled = true;
  try {
    const isNew = !editing;
    await changeWatches(isNew ? 'Add a watch' : 'Change a watch', (list) => (list.some((x) => x.id === w.id) ? list.map((x) => (x.id === w.id ? { ...w, active: x.active } : x)) : [...list, w]));
    $<HTMLDialogElement>('#watch-dialog').close();
    show('watches');
    toast(isNew ? 'Saved. The next check looks for it everywhere.' : 'Saved.');
  } catch (e) { $('#watch-error').textContent = (e as Error).message; if ((e as GitHubError).auth) failed(e); }
  finally { button.disabled = false; }
});
async function checkNow() {
  if (checkWait()) return toast(`The stores were checked less than 15 minutes ago. You can check again in ${inMinutes(checkWait())}.`);
  waitingSince = Date.now();
  renderStatus();
  const before = results?.checkedAt;
  try {
    await change<{ asked?: string }>('check-now', {}, 'Check the stores now', () => ({ asked: new Date().toISOString() }));
    while (Date.now() - waitingSince < 8 * 60000) {
      await new Promise((done) => setTimeout(done, 12000));
      if (document.hidden) continue;
      const latest = await readResults().catch(() => null);
      if (latest && latest.checkedAt !== before) { results = latest; waitingSince = 0; render(); return toast('All stores checked.'); }
    }
    toast('The check is taking longer than usual. See Recent Checks in Settings.');
  } catch (e) { failed(e); }
  finally { waitingSince = 0; renderStatus(); }
}
async function testAlert() {
  const button = $<HTMLButtonElement>('#test-alert');
  button.disabled = true;
  try { await change<{ asked?: string; test?: boolean }>('check-now', {}, 'Send a test alert', () => ({ asked: new Date().toISOString(), test: true })); toast('On its way. The email should arrive in a minute or two.'); } catch (e) { failed(e); }
  setTimeout(() => (button.disabled = false), 60000);
}
function confirmFirst(text: string, yes: string, act: () => Promise<void> | void) {
  $('#confirm-text').textContent = text;
  const button = $<HTMLButtonElement>('#confirm-yes');
  button.textContent = yes;
  button.onclick = async () => { button.disabled = true; try { await act(); } catch (e) { failed(e); } button.disabled = false; $<HTMLDialogElement>('#confirm-dialog').close(); };
  $<HTMLDialogElement>('#confirm-dialog').showModal();
}
document.addEventListener('click', async (event) => {
  const b = (event.target as HTMLElement).closest('button');
  if (!b) return;
  const { tab, action, edit, pause, remove, watchOffer, raise, editBid, removeBid } = b.dataset;
  if (tab) show(tab);
  if (action === 'add') openForm({}, null);
  if (action === 'add-bid') openBid(null);
  if (action === 'close') b.closest('dialog')!.close();
  if (action === 'clear') { for (const id of filterIds) if (id !== 'sort') setFilter(id, startWith[id]); filtersChanged(); }
  if (action === 'disconnect') confirmFirst('Disconnect this device? Your watches stay saved on GitHub.', 'Disconnect', async () => { save(tokenKey, null); save(copyKey, null); try { await caches.delete('deal-watcher'); } catch {} location.reload(); });
  if (raise) { const x = bids.find((y) => y.id === raise); if (x) raiseBid(x); }
  if (editBid) { const x = bids.find((y) => y.id === editBid); if (x) openBid(x); }
  if (removeBid) { const x = bids.find((y) => y.id === removeBid); if (x) confirmFirst(`Stop tracking your bid on ${bidName(x)}? The bid itself stays on StockX.`, 'Remove', () => changeBids('Remove a bid', (list) => list.filter((y) => y.id !== removeBid))); }
  if (edit) { const w = watches.find((x) => x.id === edit); if (w) openForm(w, w); }
  if (watchOffer) {
    const o = results!.offers.find((x) => x.id === watchOffer)!, title = shoeTitle(o), size = field('size').value,
      // Just under today's price, so the first alert isn't for this same deal.
      budget = Math.min(50000, Math.max(1500, Math.ceil(o.price / 100) * 100 - 100));
    openForm({ kind: 'model', query: title.toLowerCase().startsWith(o.brand.toLowerCase()) ? title : `${o.brand} ${title}`, size: size !== 'any' ? size : undefined, width: o.width || 'standard', budget }, null,
      `It’s ${money(o.price, o.currency)} at ${storeName(o.source_id)} now.${budget < o.price ? ' The maximum starts just below that, so you hear about the next drop.' : ''}`);
  }
  if (pause) {
    b.disabled = true;
    const on = !watches.find((x) => x.id === pause)?.active;
    try { await changeWatches(on ? 'Resume a watch' : 'Pause a watch', (list) => list.map((x) => (x.id === pause ? { ...x, active: on ? 1 : 0 } : x))); toast(on ? 'Watching again.' : 'Paused. No alerts until you resume it.'); } catch (e) { failed(e); b.disabled = false; }
  }
  if (remove) { const w = watches.find((x) => x.id === remove); if (w) confirmFirst(`Remove the watch for ${nameOf(w)}?`, 'Remove', () => changeWatches('Remove a watch', (list) => list.filter((x) => x.id !== remove))); }
});
$('#connect-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const box = $<HTMLInputElement>('#token'), button = $<HTMLButtonElement>('#connect-form button');
  button.disabled = true;
  $('#connect-error').textContent = '';
  token = box.value.trim();
  try { await load(); save(tokenKey, token); box.value = ''; connected(true); } catch (e) { $('#connect-error').textContent = (e as Error).message; }
  button.disabled = false;
});
for (const [list, run] of [[field('type'), field('run')], [input('category'), input('run')]]) list.addEventListener('change', () => setType(list, run, list.value));
for (const id of [...filterIds, 'run']) field(id).addEventListener(['search', 'max'].includes(id) ? 'input' : 'change', filtersChanged);
input('kind').addEventListener('change', kindChanged);
$('#more').addEventListener('click', () => { shown += 24; renderDeals(); });
$('#check-now').addEventListener('click', checkNow);
$('#test-alert').addEventListener('click', testAlert);
for (const [id, path] of [['#issues-link', 'issues?q=is%3Aissue'], ['#runs-link', 'actions'], ['#keys-link', 'settings/secrets/actions']]) $<HTMLAnchorElement>(id).href = `https://github.com/${repo}/${path}`;
$('#repo-name').textContent = $('#connected-repo').textContent = repo;
const sizeOptions = Array.from({ length: 29 }, (_, i) => String(4 + i / 2)).map((s) => `<option value="${s}">${s}</option>`).join('');
field('size').innerHTML += sizeOptions;
input('size').innerHTML = bidInput('size').innerHTML = sizeOptions;
// Pick up changes made on another device whenever the page comes back into view.
let lastLoad = Date.now();
document.addEventListener('visibilitychange', () => {
  if (document.hidden || !token || (!loaded && !loadProblem) || Date.now() - lastLoad < 20000 || $$('dialog[open]').length) return;
  lastLoad = Date.now();
  load().catch(couldNotLoad);
});
setInterval(() => { if (!document.hidden && loaded) { renderStatus(); renderBids(); } }, 60000);
if (token) {
  try { ({ watches, settings, bids } = { watches, settings, bids, ...JSON.parse(saved(copyKey) ?? '{}') }); } catch {}
  connected(true);
  showTab(tabInAddress());
  render();
  showStoredPrices();
  load().catch(couldNotLoad);
} else { connected(false); showTab(tabInAddress()); }
