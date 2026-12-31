import { expect, test } from 'bun:test';
import { shoeType } from '../src/shoe-type';
import { isType, matches, type Offer, type Watch } from '../src/types';
const all = (type: string, shoes: [string, string, string?][]) => { for (const [brand, title, store] of shoes) expect(`${title}: ${shoeType(title, brand, store)}`).toBe(`${title}: ${type}`); };
test('everyday running shoes are known by model, however a store writes it', () =>
  all('daily', [['ASICS', 'ASICS MEN AND WOMEN’S SUPERBLAST 3'], ['ASICS', 'Gel-Nimbus 28 Wide'], ['HOKA', 'HOKA Men’s Clifton (Wide) 10'], ['HOKA', 'Hoka Skyward X'], ['NIKE', 'Air Zoom Pegasus 42 Volt Tint Mens Running Shoes', 'shoepalace'], ['NEW BALANCE', 'Fresh Foam X 880v15'], ['BROOKS', 'Brooks Glycerin 23 Nightlife Collection'], ['ON', 'Cloudmonster Hyper'], ['PUMA', 'Velocity NITRO™ 4'], ['TOPO ATHLETICS', 'Topo Atmos']]));
test('support, racing and trail models keep their own type', () => {
  all('stability', [['ASICS', 'Gel-Kayano 32'], ['BROOKS', 'Glycerin GTS 23'], ['HOKA', 'Arahi 8']]);
  all('race', [['NIKE', 'Vaporfly 4'], ['ADIDAS', 'Adizero Adios Pro 4'], ['NEW BALANCE', 'FuelCell SuperComp Elite v5']]);
  all('trail', [['HOKA', 'Speedgoat 6 GTX'], ['NIKE', 'Pegasus Trail 5'], ['ALTRA', 'Lone Peak 9']]);
});
test('retro and lifestyle versions are casual, not running shoes', () =>
  all('casual', [['PUMA', 'LaFrancé RNR Trail Sneakers'], ['CROCS', 'Quick Trail Low'], ['NIKE', 'Air Force 1 Low Kobe Bryant'], ['JORDAN', 'Air Jordan 4 Retro Basketball Shoes', 'shoepalace'], ['ASICS', 'Gel-Kayano 14'], ['ASICS', 'Gel-Nimbus 10.1'], ['NIKE', 'Zoom Vomero 5'], ['NIKE', 'Air Pegasus 2K5'], ['SAUCONY', 'ProGrid Triumph 4'], ['ON', 'Cloudswift 3 AD'], ['ADIDAS', 'Samba OG'], ['VANS', 'Ghost 17']]));
test('“running shoes” in a title counts, except where a store says it of everything', () => {
  all('daily', [['UNDER ARMOUR', 'UA HB Runner 2 Men’s Running Shoes', 'underarmour']]);
  all('casual', [['NIKE', 'Air Max 90 Mens Running Shoes', 'shoepalace']]);
  all('sandals', [['HOKA', 'Ora Recovery Slide']]);
  all('boots', [['TIMBERLAND', 'Premium 6-Inch Boot']]);
});
test('basketball shoes are known by model or by the store’s own words', () =>
  all('basketball', [['NIKE', 'LeBron XXIII'], ['NIKE', 'Nike G.T. Cut 4'], ['NIKE', 'A’One A’ja Wilson'], ['JORDAN', 'Luka 5'], ['ADIDAS', 'Harden Vol. 8'], ['PUMA', 'MB.05'], ['ANTA', 'Kai 2 “Dallas”'], ['REEBOK', 'BB 1000 Retro Basketball Shoes', 'reebok']]));
test('shoes for other sports, work and dressing up get no type', () =>
  all('unknown', [['NIKE', 'Mercurial Superfly 10 Academy FG/MG'], ['NIKE', 'Pegasus 1 G Golf Shoes'], ['REEBOK', 'Nano X5 Training Shoes'], ['K-SWISS', 'HYPERCOURT SUPREME 2'], ['EUROSTAR', 'Tuffy'], ['SKECHERS', 'Cessnock SR'], ['COLE HAAN', 'ØriginalGrand Wingtip Oxfords'], ['ALTRA', 'Timp Hiker GTX', 'altra']]));
test('only running stores leave a shoe they don’t recognize without a type', () => {
  all('unknown', [['TRACKSMITH', 'Eliot Runner', 'fit2run']]);
  all('casual', [['REEBOK', 'Club C 85', 'reebok'], ['VANS', 'Old Skool', 'undefeated']]);
});
test('“running” covers every kind of running shoe and nothing else', () => {
  for (const type of ['daily', 'stability', 'race', 'trail']) expect(isType('running', type)).toBe(true);
  for (const type of ['basketball', 'casual', 'boots', 'sandals', 'unknown']) expect(isType('running', type)).toBe(false);
  expect(isType('daily', 'race')).toBe(false);
  expect(isType('any', 'unknown')).toBe(true);
  const w = { kind: 'category', category: 'running', query: '', fit: 'men', size_system: 'US', size: '11', colour: '', budget: 20000, min_discount: 0, active: 1 } as Watch,
    o = { id: 'a:1', source_id: 'a', title: 'Speedgoat 6', brand: 'HOKA', category: 'trail', fit: 'men', size_system: 'US', size: '11', colour: '', price: 9000, reference_price: null, available: 1, checked_at: new Date().toISOString() } as Offer;
  expect(matches(w, o)).toBe(true);
  expect(matches(w, { ...o, category: 'casual' })).toBe(false);
});
