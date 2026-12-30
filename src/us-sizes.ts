// US shoe sizes and widths, as US shops actually write them.
export type Width = 'narrow' | 'standard' | 'wide' | 'xwide';
export const widths: Width[] = ['narrow', 'standard', 'wide', 'xwide'];
export interface UsSize {
  men: string | null;
  women: string | null;
  plain: string | null;
}
const number = '(\\d{1,2}(?:\\.[05])?)(?![\\d.])';
const clean = (n: string | undefined) => {
  if (!n) return null;
  const value = Number(n);
  return value >= 1 && value <= 20 ? String(value) : null;
};
// "10.5", "M10 / W11.5", "9.5 M / 11 W", "10 (W11.5)", "W11.5 (M10)". Anything ambiguous, such
// as "10 (11.5)" with no letter, returns null: a wrong size is worse than none.
export function usSize(raw: string): UsSize | null {
  const text = raw.trim().toUpperCase().replace(/^US\s*/, '');
  const plain = clean(text.match(new RegExp(`^${number}$`))?.[1]);
  if (plain) return { men: null, women: null, plain };
  const after = text.match(new RegExp(`^${number}\\s*M\\s*/\\s*${number}\\s*W$`));
  const before = text.match(new RegExp(`^${number}\\s*W\\s*/\\s*${number}\\s*M$`));
  const women = clean(after?.[2] ?? before?.[1] ?? text.match(new RegExp(`W[\\s.(]{0,2}${number}`))?.[1]);
  const men = clean(
    after?.[1] ?? before?.[2] ?? text.match(new RegExp(`M\\s*${number}`))?.[1] ??
      text.match(new RegExp(`^${number}\\s*[(/]?\\s*W`))?.[1],
  );
  if (!men || !women) return null;
  // Women's US sizes run 1 to 2 above men's; any other gap is a shop typo.
  const gap = Number(women) - Number(men);
  return gap >= 1 && gap <= 2 ? { men, women, plain: null } : null;
}
// Letter widths mean different things by department: D is standard for men and
// wide for women.
export function usWidth(raw: string, fit: string): Width | null {
  // "D - Medium" and "Wide (2E)" name the width twice; the word is the clear one.
  const parts = raw.split(/\s+-\s+|[()]/).map((s) => s.trim()).filter(Boolean);
  if (parts.length > 1) return usWidth(parts.reduce((a, b) => (b.length > a.length ? b : a)), fit);
  const text = raw.trim().toLowerCase().replace(/[\s-]+/g, '');
  if (!text || /^(regular|standard|medium|normal|m)$/.test(text)) return 'standard';
  if (/^(narrow|2a|aa|4a|n)$/.test(text)) return 'narrow';
  if (/^(wide|w|2w)$/.test(text)) return 'wide';
  if (/^(xwide|extrawide|xxwide|4e|6e|eeee)$/.test(text)) return 'xwide';
  const women = fit === 'women';
  if (text === 'b') return women ? 'standard' : 'narrow';
  if (text === 'd') return women ? 'wide' : 'standard';
  if (text === '2e' || text === 'ee') return women ? 'xwide' : 'wide';
  return null;
}
export const widthInTitle = (title: string, fit: string): Width => {
  const found = title.match(/\b(extra[ -]?wide|x-?wide|wide|narrow|[246]e|2a)\b/i)?.[1];
  return (found && usWidth(found, fit)) || 'standard';
};
// Standard width is left unsaid, as shops do.
export const widthLabel=(width?:string)=>({narrow:' narrow',wide:' wide',xwide:' extra wide'} as Record<string,string>)[width??'']??'';
