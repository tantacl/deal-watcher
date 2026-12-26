// Region describes the storefront, not a guaranteed parcel origin or arrival date.
export type ShopRegion = 'IE' | 'EU' | 'US';
export function shopRegion(id:string):ShopRegion { if(['misterrunning','warehouse','21run'].includes(id))return 'EU';return ['amphibian','runhub','elverys','lifestyle','sportsdirect'].includes(id)?'IE':'US'; }
export function shopLocation(id:string) {const region=shopRegion(id);if(region==='US')return {region,flag:'🇺🇸',label:'US shop'};return {region,flag:region==='EU'?'🇪🇺':'🇮🇪',label:region==='EU'?'EU shop':'Irish shop'};}
// Keep native Unicode flags; the browser and OS choose their presentation.
export function shopFlag(id:string){return `<span class="shop-flag" aria-hidden="true">${shopLocation(id).flag}</span>`;}
