import { expect, test } from 'bun:test';
import { shoeType } from '../src/shoe-type';
const all = (type: string, shoes: [string, string, string?][]) => { for (const [brand, title, store] of shoes) expect(`${title}: ${shoeType(title, brand, store)}`).toBe(`${title}: ${type}`); };
test('everyday running shoes are known by model, however a store writes it', () =>
  all('daily', [['ASICS', 'ASICS MEN AND WOMEN’S SUPERBLAST 3'], ['ASICS', 'Gel-Nimbus 28 Wide'], ['HOKA', 'HOKA Men’s Clifton (Wide) 10'], ['HOKA', 'Hoka Skyward X'], ['NIKE', 'Air Zoom Pegasus 42 Volt Tint Mens Running Shoes', 'shoepalace'], ['NEW BALANCE', 'Fresh Foam X 880v15'], ['BROOKS', 'Brooks Glycerin 23 Nightlife Collection'], ['ON', 'Cloudmonster Hyper'], ['PUMA', 'Velocity NITRO™ 4'], ['TOPO ATHLETICS', 'Topo Atmos']]));
test('support, racing and trail models keep their own type', () => {
  all('stability', [['ASICS', 'Gel-Kayano 32'], ['BROOKS', 'Glycerin GTS 23'], ['HOKA', 'Arahi 8']]);
  all('race', [['NIKE', 'Vaporfly 4'], ['ADIDAS', 'Adizero Adios Pro 4'], ['NEW BALANCE', 'FuelCell SuperComp Elite v5']]);
  all('trail', [['HOKA', 'Speedgoat 6 GTX'], ['NIKE', 'Pegasus Trail 5'], ['ALTRA', 'Lone Peak 9']]);
});
test('retro and lifestyle versions are not called running shoes', () =>
  all('unknown', [['ASICS', 'Gel-Kayano 14'], ['ASICS', 'Gel-Nimbus 10.1'], ['NIKE', 'Zoom Vomero 5'], ['NIKE', 'Air Pegasus 2K5'], ['SAUCONY', 'ProGrid Triumph 4'], ['ON', 'Cloudswift 3 AD'], ['ADIDAS', 'Samba OG'], ['VANS', 'Ghost 17']]));
test('“running shoes” in a title counts, except where a store says it of everything', () => {
  all('daily', [['UNDER ARMOUR', 'UA HB Runner 2 Men’s Running Shoes', 'underarmour']]);
  all('unknown', [['NIKE', 'Air Max 90 Mens Running Shoes', 'shoepalace']]);
  all('sandals', [['HOKA', 'Ora Recovery Slide']]);
  all('boots', [['TIMBERLAND', 'Premium 6-Inch Boot']]);
});
