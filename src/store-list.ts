// General shoe stores and brand sites. Each one's robots.txt allows these
// pages, and each answers this app under its own name.
export interface Shop {
  id: string;
  name: string;
  url: string;
  adapter: string;
  collections: string[];
  sizeSystem: string;
  // Where the shop writes the color when it isn't one of the shoe's options.
  color?: 'parentheses' | 'dash' | 'in' | 'pipes' | 'tag' | 'link' | 'description';
}
const feed = (id: string, name: string, url: string, collections: string[], color?: Shop['color']): Shop => ({ id, name, url, adapter: 'shopify-us', collections, sizeSystem: 'US', color });
const pages = (id: string, name: string, url: string): Shop => ({ id, name, url, adapter: 'pages', collections: [], sizeSystem: 'US' });
// These publish their whole men's section with every size.
export const feedStores: Shop[] = [
  feed('shoepalace', 'Shoe Palace', 'https://www.shoepalace.com', ['mens-footwear'], 'parentheses'),
  feed('dtlr', 'DTLR', 'https://www.dtlr.com', ['men-footwear'], 'tag'),
  feed('wss', 'WSS', 'https://www.shopwss.com', ['all-mens-shoes']),
  feed('shoebacca', 'Shoebacca', 'https://www.shoebacca.com', ['mens-sneakers-on-sale'], 'tag'),
  feed('oneness', 'Oneness Boutique', 'https://www.onenessboutique.com', ['mens-shoes'], 'in'),
  feed('sneakerpolitics', 'Sneaker Politics', 'https://sneakerpolitics.com', ['mens-sneakers', 'footwear'], 'dash'),
  feed('extrabutter', 'Extra Butter', 'https://extrabutterny.com', ['mens-footwear'], 'description'),
  feed('feature', 'Feature', 'https://feature.com', ['mens-footwear'], 'dash'),
  feed('undefeated', 'Undefeated', 'https://undefeated.com', ['mens-footwear'], 'dash'),
  feed('concepts', 'Concepts', 'https://cncpts.com', ['mens-footwear', 'mens-footwear-sale'], 'parentheses'),
  feed('bodega', 'Bodega', 'https://bdgastore.com', ['mens-footwear']),
  feed('kith', 'Kith', 'https://kith.com', ['footwear-sale'], 'dash'),
  feed('amamaniere', 'A Ma Maniére', 'https://www.a-ma-maniere.com', ['footwear'], 'tag'),
  feed('socialstatus', 'Social Status', 'https://www.socialstatuspgh.com', ['footwear'], 'tag'),
  feed('lapstone', 'Lapstone & Hammer', 'https://www.lapstoneandhammer.com', ['mens-footwear'], 'dash'),
  feed('reebok', 'Reebok', 'https://www.reebok.com', ['mens-shoes']),
  feed('colehaan', 'Cole Haan', 'https://www.colehaan.com', ['mens-shoes']),
  feed('stevemadden', 'Steve Madden', 'https://www.stevemadden.com', ['mens-sneakers', 'mens-boots', 'mens-sandals']),
  feed('sperry', 'Sperry', 'https://www.sperry.com', ['men-footwear'], 'link'),
  feed('dcshoes', 'DC Shoes', 'https://www.dcshoes.com', ['mens-shoes']),
  feed('kswiss', 'K-Swiss', 'https://kswiss.com', ['mens-shoes'], 'pipes'),
  feed('allbirds', 'Allbirds', 'https://www.allbirds.com', ['mens-sneakers'], 'dash'),
  feed('olukai', 'OluKai', 'https://olukai.com', ['mens-shoes'], 'dash'),
];
// These have no feed, so shoes are read one page at a time (us-pages.ts).
export const pageStores: Shop[] = [
  pages('nike', 'Nike', 'https://www.nike.com'),
  pages('puma', 'Puma', 'https://us.puma.com'),
  pages('underarmour', 'Under Armour', 'https://www.underarmour.com'),
  pages('footlocker', 'Foot Locker', 'https://www.footlocker.com'),
  pages('champs', 'Champs Sports', 'https://www.champssports.com'),
  pages('zappos', 'Zappos', 'https://www.zappos.com'),
  pages('journeys', 'Journeys', 'https://www.journeys.com'),
  pages('hibbett', 'Hibbett', 'https://www.hibbett.com'),
  pages('rackroom', 'Rack Room Shoes', 'https://www.rackroomshoes.com'),
  pages('skechers', 'Skechers', 'https://www.skechers.com'),
  pages('crocs', 'Crocs', 'https://www.crocs.com'),
  pages('clarks', 'Clarks', 'https://www.clarks.com'),
];
// Their pages show each color's price but not which sizes are left.
export const sizeUnconfirmed = (id: string) => id === 'nike' || id === 'puma';
// Beyond watched shoes, these read through their men's shoes a part at a time.
export const browsed = (id: string) => ['nike', 'puma', 'underarmour'].includes(id);
