// Where the figures of a card come from. The card says it under them; without one it says that no source was named, so a
// model is never asked to make one up.
import type { DataOrigin } from '../../../../apiTypes.js';

/**
 * The three fields a tool that draws figures takes. Spread them into its `properties`. Four of those tools ride on every
 * turn, so the fields say little: the rule itself (as a tool gave it, never made up) is said once, in chat.ts liveToolsBlock.
 */
export const ORIGIN_PARAMS = {
  source: { type: 'string', description: 'Who the figures come from: "Eurostat", "sales.csv", "Your message".' },
  sourceUrl: { type: 'string', description: 'Their page, as a tool returned it.' },
  asOf: { type: 'string', description: 'Their day or period: "2026-01-31", "Q4 2025".' }
} as const;

const words = (value: unknown, most: number): string | undefined => {
  const text = typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
  return text ? text.slice(0, most) : undefined;
};

export const originOf = (args: Record<string, unknown> | undefined): DataOrigin | undefined => {
  const link = words(args?.sourceUrl, 2000);
  let url: string | undefined;
  let host: string | undefined;
  try {
    const parsed = link ? new URL(link) : null;
    if (parsed && /^https?:$/.test(parsed.protocol)) {
      url = parsed.toString();
      host = parsed.hostname.replace(/^www\./, '');
    }
  } catch {
    // Not an address: the name stands without a link.
  }
  const name = words(args?.source, 120) ?? host;
  const asOf = words(args?.asOf, 40);
  // A date alone is worth saying too; the card writes "As of".
  return name || asOf ? { name: name ?? '', url: name ? url : undefined, asOf } : undefined;
};
