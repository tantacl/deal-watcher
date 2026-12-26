// Stores write colorways as "A - B", "A / B", "A | B", "A-B" or "A with B".
// They are always shown as "A/B". Names in parentheses are left alone.
const compound = /(?:^|[\s/])(?:off|multi|hi|semi|tie|two|tri|glow|in|the|x)$/i;
export function colorway(raw: string): string {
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
