// Most stores don't say what a shoe is for, so running shoes are recognized by
// model. Version numbers matter: a Gel-Kayano 32 is a running shoe, while the
// reissued Gel-Kayano 14 is sold as an everyday sneaker.
type Running = 'daily' | 'stability' | 'race' | 'trail';
// Checked in this order, so "Glycerin GTS" is stability before it is a Glycerin.
const models: Record<string, Partial<Record<Running, RegExp>>> = {
  ASICS: {
    race: /metaspeed|magic speed|metasprint|hypersprint|hyper (?:ld|md|sprint)|noosa tri/,
    stability: /kayano (?:2[5-9]|3\d|4\d)|gt [1-4]000/,
    trail: /trabuco 1[0-9]|fuji ?speed|fuji ?lite/,
    daily: /(?:nova|super|sonic|mega|versa|dyna)blast|glideride|evoride|nimbus (?:lite )?(?:2\d|3\d)|cumulus (?:2\d|3\d)|contend \d/,
  },
  HOKA: {
    race: /cielo|rocket x|carbon x|crescendo/,
    stability: /arahi|gaviota/,
    trail: /speedgoat [4-9]|zinal|torrent \d|tecton/,
    daily: /(?:clifton|bondi|rincon) \d|mach (?:x )?\d|skyflow|skyward|solimar|kawana/,
  },
  BROOKS: {
    race: /hyperion elite|wire (?:v ?)?\d|draft xc|qw k/,
    stability: /adrenaline|gts|\bbeast\b|\bariel\b/,
    trail: /cascadia|caldera|catamount|divide \d/,
    daily: /ghost|glycerin|launch \d|revel|trace \d|hyperion/,
  },
  SAUCONY: {
    race: /endorphin|kilkenny|havok|showdown|terminal vt|spitfire|sinister/,
    stability: /guide (?:1[0-9]|2\d)|hurricane 2\d|omni 2\d|tempus/,
    trail: /peregrine|xodus|blaze tr/,
    daily: /ride (?:1[0-9]|2\d)|triumph (?:1[89]|2\d)|kinvara 1\d|kinvara 2\d|echelon \d|freedom \d|\baxon|cohesion/,
  },
  ON: {
    race: /cloudboom|cloudspike/,
    stability: /cloudflyer/,
    trail: /cloudultra|cloudvista|cloudventure/,
    daily: /cloud(?:surfer|monster|runner|stratus|flow|eclipse|swift|go)\b/,
  },
  NIKE: {
    race: /vaporfly|alphafly|zoom fly|streakfly|dragonfly|zoom victory|victory 2|maxfly|superfly elite|rival (?:distance|multi|sprint|jump|xc|fly|\d)|zoom mamba|javelin elite|jump elite|pole vault|ja fly|rotational|zoom sd/,
    stability: /structure (?:2\d|3\d|plus)|infinity ?(?:run|rn)/,
    trail: /wildhorse|zegama|kiger|juniper/,
    daily: /pegasus (?:3[3-9]|4\d|5\d|plus|premium)|vomero (?:1[4-9]|2\d|plus|premium)|quest \d|winflo|downshifter|invincible|interact run|journey run|revolution \d/,
  },
  ADIDAS: {
    race: /adizero (?:adios pro|adios \d|pro evo|prime|takumi|ambition|avanti|finesse|hj|lj|javelin|sprintstar|throws)|prime sp|distancestar|sprintstar|throwstar/,
    stability: /supernova solution|solar ?control|adistar cs/,
    trail: /terrex (?:agravic|speed|soulstride)/,
    daily: /adizero (?:evo sl|boston|sl)|ultra ?boost (?:2\d|5|light)|supernova (?:rise|prima|comfort|ease|stride)|hyperboost edge|solar ?(?:glide|boost)|duramo|run ?falcon|pureboost 2\d/,
  },
  'NEW BALANCE': {
    race: /super ?comp|\bsc (?:elite|pacer|trainer|mdx|ldx)|\b(?:md[58]00|sd100|ld5k|xc5k|xc700|xc ?7|xc seven)/,
    stability: /860 ?v1\d|vongo/,
    trail: /hierro|summit unknown/,
    daily: /(?:880|1080) ?v1\d|fresh foam x (?:more|balos|ellipse)|more v\d|rebel v\d|ellipse|balos|propel v\d|flite/,
  },
  PUMA: {
    race: /deviate nitro elite|fast ?r nitro|evospeed (?:\d|sprint|distance|long|high|triple|forte|javelin|throw|tokyo|brush|mid)|(?:distance|jump) nitro elite/,
    stability: /forever ?run/,
    daily: /velocity nitro|magmax|deviate nitro|electrify nitro|liberate nitro/,
  },
  MIZUNO: {
    race: /rebellion|wave duel/,
    stability: /inspire (?:1[5-9]|2\d)|horizon \d/,
    daily: /wave rider (?:2\d|3\d)|neo vista|neo zen|wave sky/,
  },
  'UNDER ARMOUR': {
    race: /velociti (?:elite|pro)|brigade xc/,
    daily: /charged (?:assert|pursuit|bandit|rogue|surge)|surge \d|velociti|infinite|hovr (?:sonic|phantom|machina)/,
  },
  ALTRA: {
    race: /vanish/,
    stability: /provision/,
    trail: /lone peak|olympus|\btimp\b|mont blanc|superior|experience wild|outroad/,
    daily: /escalante|torin|experience (?:flow|form)|fwd via|paradigm|rivera/,
  },
  DIADORA: { race: /\bgara\b/, stability: /vigore/, daily: /nucleo|mythos|frequenza|atomo/ },
  'TOPO ATHLETIC': { trail: /mtn racer|ultraventure|traverse|terraventure/, daily: /atmos|phantom|fli lyte|specter|cyclone|magnifly|\baura\b|\bst 5/ },
  SALOMON: { trail: /speedcross|sense ride|genesis|ultra glide/, daily: /aero (?:glide|blaze)/ },
  REEBOK: { daily: /float ?zig|floatride/ },
  SKECHERS: { daily: /go run|max road|aero (?:burst|spark)/ },
  ALLBIRDS: { daily: /(?:tree|wool) dasher|tree flyer/ },
};
const aliases: Record<string, string> = { 'TOPO ATHLETICS': 'TOPO ATHLETIC', TOPO: 'TOPO ATHLETIC', 'BROOKS RUNNING': 'BROOKS' };
// Lifestyle editions that share a running shoe's name.
const lifestyle = /\b(?:pro ?grid|grid|lifestyle|paf|post archive|ad|all day|mules?|slides?|golf|cleats?)\b/;
// This store calls nearly every sneaker a running shoe, the Air Max 90 included.
const loose = new Set(['shoepalace']);
// `text` is the title, plus the store's own description of the type if it has one.
export function shoeType(text: string, brand = '', store = ''): string {
  if (/\b(boots?|booties|chukkas?)\b/i.test(text)) return 'boots';
  if (/\b(sandals?|slides?|flip[ -]?flops?|clogs?|slippers?)\b/i.test(text)) return 'sandals';
  if (/\btrail\b/i.test(text)) return 'trail';
  const name = text.normalize('NFKD').replace(/[\u0300-\u036f™®©’']/g, '').toLowerCase().replace(/\b(?:x[ -]?wide|extra wide|wide|narrow|mens?|womens?|unisex)\b/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
  if (lifestyle.test(name)) return 'unknown';
  const known = models[aliases[brand] ?? brand] ?? {};
  for (const type of ['race', 'stability', 'trail', 'daily'] as const) if (known[type]?.test(name)) return type;
  if (/\bspikes?\b/.test(name)) return /track|distance|sprint|cross country/.test(name) ? 'race' : 'unknown';
  return !loose.has(store) && /\brunning (?:shoes?|sneakers?)\b/.test(name) ? 'daily' : 'unknown';
}
