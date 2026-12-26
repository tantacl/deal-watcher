// Stores write colorways as "A - B", "A / B", "A | B", "A-B" or "A with B".
// They are always shown as "A/B". Names in parentheses are left alone.
const compound = /(?:^|[\s/])(?:off|multi|hi|high|low|semi|tie|two|tri|glow|in|the|x)$/i;
export function colorway(raw: string): string {
  // Some stores write everything in capitals or in lowercase.
  if ((/[A-Z]{4}/.test(raw) && raw === raw.toUpperCase()) || (/[a-z]{3}/.test(raw) && raw === raw.toLowerCase())) raw = raw.toLowerCase().replace(/(^|[\s/("'-])([a-z])/g, (_, gap: string, c: string) => gap + c.toUpperCase());
  return raw
    .replace(/\([^)]*\)|[^(]+/g, (part) =>
      part.startsWith('(')
        ? ` ${part}`
        : part
            .replace(/\s*(?:\/+|\||,)\s*|\s+(?:with|and|&)\s+/gi, '/')
            .replace(/\s+[-–—]+\s*|[-–—]+\s+/g, '/')
            // "Off-White" and "Multi-Color" are single colors.
            .replace(/[-–—]/g, (dash, at: number, all: string) => (compound.test(all.slice(0, at)) ? dash : '/')),
    )
    .replace(/\/{2,}/g, '/')
    .replace(/\s+/g, ' ')
    .replace(/\s*\/\s*/g, '/')
    .replace(/^[\s/]+|[\s/]+$/g, '');
}
