import { shoeIdentity } from './shoe-identity';
import type { Secrets } from './secrets';
export interface Statement { bind(...values: unknown[]): Statement; all<T=Record<string,unknown>>(): Promise<{results:T[]}>; first<T=Record<string,unknown>>(): Promise<T|null>; run(): Promise<unknown>; }
export interface DB { dialect?:'sqlite'|'postgres'; prepare(sql:string):Statement; batch(statements:Statement[]):Promise<unknown>; }
export interface Env { DB:DB; REVISION?:string; RESEND_API_KEY?:string; EMAIL_FROM?:string; APP_URL?:string; CRON_SECRET?:string; DAILY_EMAIL_LIMIT?:string; REQUIRE_PREFLIGHT?:boolean; MARKET?:'US'; GMAIL?:Secrets['gmail'];
 // The user's own address when alerts go out through Resend.
 INBOX?:string;
 // Alerts as GitHub issues, which GitHub emails to the repository's owner.
 ALERTS?:{repo:string;token:string;mention:string};
 // Read every shop again, whatever was checked earlier in the day.
 FRESH?:boolean;
 EBAY?:Secrets['ebay']; STOCKX?:Secrets['stockx'];
 // Milliseconds between StockX requests; tests shorten it.
 STOCKX_GAP?:number;
 // Set for the desktop app: everyone at this PC is the same person, in any browser.
 OWNER?:string;
 // Automatic checks are switched on in Windows.
 SCHEDULED?:boolean; }
export interface Offer { id:string; source_id:string; product_id:string; title:string; brand:string; category:string; fit:string; size_system:string; size:string; width?:string; colour:string; price:number; reference_price:number|null; currency:string; image:string; url:string; available:number; checked_at:string; }
export interface Watch { id:string; owner_id:string; email:string; kind:string; query:string; category:string; fit:string; size_system:string; size:string; width?:string; colour:string; budget:number; min_discount:number; active:number; created_at:string; consent_at:string; }
// A watch without a maximum price; shoes above this are never collected.
export const anyPrice = 150000;
// "running" covers all four kinds of running shoe.
export const isRunning=(type:string)=>['running','daily','stability','race','trail'].includes(type);
export const categories = ['any','running','daily','stability','race','trail','basketball','casual','boots','sandals'];
export const isType=(type:string,category:string)=>type==='any'||type===category||(type==='running'&&isRunning(category));
export const freshCutoff = () => new Date(Date.now()-30*60*60*1000).toISOString();
export const money = (cents:number,currency='EUR') => new Intl.NumberFormat(currency==='USD'?'en-US':'en-IE',{style:'currency',currency,minimumFractionDigits: cents%100 ? 2:0,maximumFractionDigits: cents%100 ? 2:0}).format(cents/100);
export function discount(o:Pick<Offer,'price'|'reference_price'>) { return o.reference_price && o.reference_price>o.price ? Math.floor((o.reference_price-o.price)*100/o.reference_price):0; }
// "Lone Peak 9+" is a different shoe from "Lone Peak 9".
const modelWords=(s:string):string[]=>s.toLowerCase().replace(/(\w)\+/g,'$1plus').match(/[a-z0-9]+/g)??[];
export function matches(w:Watch,o:Offer) {
  const sizeSystem=w.size_system===o.size_system||(w.kind==='model'&&w.size_system===`STORE:${o.source_id}`&&o.size_system==='unknown');
  if(!w.active || !o.available || o.checked_at<freshCutoff() || !sizeSystem || w.size!==o.size || o.price>w.budget || discount(o)<w.min_discount) return false;
  // Shops that don't mention a width are selling the standard one.
 if(w.width&&(o.width||'standard')!==w.width) return false;
 if(w.fit==='kids' ? o.fit!=='kids' : o.fit==='kids'||o.fit==='unknown'||(w.fit!=='any' && w.fit!==o.fit && o.fit!=='unisex')) return false;
  if(w.kind==='category' && !isType(w.category,o.category)) return false;
  if(w.kind==='brand' && w.query.toLowerCase()!==o.brand.toLowerCase()) return false;
  if(w.kind==='model') { // "Skyward X -2" means Skyward X but not Skyward X 2.
 const skipped=[...w.query.matchAll(/(?:^|\s)-(\S+)/g)].flatMap(m=>modelWords(m[1])),query=w.query.replace(/(^|\s)-\S+/g,' '),tokens=modelWords(query),titleTokens=modelWords(`${o.brand} ${o.title}`);if(skipped.some(t=>titleTokens.includes(t)))return false; if(!tokens.length || (!tokens.every(t=>titleTokens.includes(t)) && (shoeIdentity(o).confidence!=='normalized'||shoeIdentity({...o,title:query}).key!==shoeIdentity(o).key)))return false; }
  return !w.colour || o.colour.toLowerCase().includes(w.colour.toLowerCase());
}
