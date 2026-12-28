// How the Models workspace words a price for THIS person (ux-app-models-dollars-governed).
//
// Every price on the page goes through here with the person's display context (services/costDisplay.ts
// costContextFromAllowance): a dollar view (admins, exempt accounts, metering off) reads exactly as before; anyone
// else — a governed person, a guest, a usage status not loaded yet — never sees $ or cents. They see a price relative
// to a named model ("about 4× the Standard model") and, for an image, the share of their usage it takes ("≈0.4% of your
// usage") once that share is known. The observed provider spend ("Your provider cost") is a dollar fact about the
// platform's bill, not theirs, so it is hidden for them.
//
// Text models get no share: a share per million tokens reads as "≈150% of your usage", which says nothing useful.

import { costLabel, type CatalogModel } from '../../services/modelCatalog';
import type { ModelShowcaseRow } from '../../shared/modelShowcase';
import { TIER_PRESETS } from '../../shared/comic/models';
import { UNKNOWN_USAGE_SHARE, compactUsageShare, formatCostForUser, type CostDisplayContext } from '../../services/costDisplay';
import { focusedTextModels, knownTokenPrice, modelKey, modelPrice } from './workspaceData';

/** The image model every other is compared with: the one Comic Studio's Standard pages are drawn with (the owner's switch moves it). */
export const imagePriceAnchorId = (): string => TIER_PRESETS.standard.model;

/** A named comparison point for one price axis. */
export interface PriceAnchor {
  id: string;
  name: string;
  usd: number;
}

/** A text model's comparison point: the middle-priced featured model, both axes. */
export interface TextPriceAnchor {
  key: string;
  name: string;
  input: number;
  output: number;
}

export interface ImagePriceWords {
  /** "$0.03" (dollar view), or "about 4× {model}", "Baseline for comparison", "Free", "Not reported". */
  text: string;
  /** "≈0.4% of your usage" — a governed person whose share is known; otherwise absent. */
  share?: string;
}

export interface TokenPriceWords {
  /** The full words: "$2.00", "about 4× Model name", "Baseline for comparison", "Free", "Not reported". */
  text: string;
  /** The same for a narrow cell: "$2.00", "about 4×", "Baseline", "Free", "Not reported". */
  compact: string;
}

const NOT_REPORTED = 'Not reported';
const BASELINE = 'Baseline for comparison';
const trimZero = (s: string) => s.replace(/\.0$/, '');

/** Dollars as the workspace always showed them (four decimals at most; an absent figure is not reported). */
const usdText = (value?: number | null): string =>
  value == null || !Number.isFinite(value) ? NOT_REPORTED : new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 4 }).format(value);

/**
 * A price as a multiple of another: "about 4× {model}", "about 1.5×", "about 0.5× …", "about the same as …",
 * "under 0.1× …". Null when either price is missing or not positive. No currency, ever.
 */
export const relativePrice = (value: number, anchor: number, anchorName?: string): string | null => {
  if (!(Number.isFinite(value) && value > 0 && Number.isFinite(anchor) && anchor > 0)) return null;
  const ratio = value / anchor;
  const of = anchorName ? ` ${anchorName}` : '';
  const factor = ratio >= 10 ? String(Math.round(ratio)) : ratio >= 0.1 ? trimZero(ratio.toFixed(1)) : null;
  if (factor === '1' || Math.abs(ratio - 1) < 0.05) return anchorName ? `about the same as ${anchorName}` : 'about the same';
  if (factor === null) return `under 0.1×${of}`;
  return `about ${factor}×${of}`;
};

const listUsd = (row: ModelShowcaseRow, resolution: string): number | null => {
  const price = row.listPrices.find((p) => p.resolution === resolution);
  return price && Number.isFinite(price.usd) && price.usd >= 0 ? price.usd : null;
};

/** The image comparison point at a resolution: the Standard model when it is priced there, else the first priced row. */
export const imagePriceAnchor = (rows: readonly ModelShowcaseRow[], resolution: string): PriceAnchor | null => {
  const priced = rows.filter((row) => (listUsd(row, resolution) ?? 0) > 0);
  const pick = priced.find((row) => row.modelId === imagePriceAnchorId()) ?? priced[0];
  return pick ? { id: pick.modelId, name: pick.name, usd: listUsd(pick, resolution) as number } : null;
};

/** One image model's reference price per image at a resolution, in this person's words. */
export const imagePriceText = (row: ModelShowcaseRow, resolution: string, anchor: PriceAnchor | null, ctx: CostDisplayContext): ImagePriceWords => {
  const usd = listUsd(row, resolution);
  if (usd === null) return { text: NOT_REPORTED };
  if (!ctx.governed) return { text: usdText(usd) };
  if (usd === 0) return { text: 'Free' };
  // Reference prices are the provider's list price, which is what the included usage counts (no markup to take out).
  const formatted = formatCostForUser(usd, ctx);
  const share = formatted === UNKNOWN_USAGE_SHARE ? undefined : formatted;
  const relative = anchor && anchor.id !== row.modelId ? relativePrice(usd, anchor.usd, anchor.name) : null;
  const text = relative ?? (anchor?.id === row.modelId ? BASELINE : share ?? NOT_REPORTED);
  return share ? { text, share } : { text };
};

/**
 * Observed provider spend per page call (a median of the platform's bill): dollars for a dollar view, null — the
 * figure and its label are not shown — for anyone else.
 */
export const observedCostText = (usd: number | null | undefined, ctx: CostDisplayContext): string | null =>
  ctx.governed ? null : usdText(usd);

/** The text comparison point: the middle-priced featured model with both prices known (lower middle on a tie). */
export const textPriceAnchor = (models: readonly CatalogModel[]): TextPriceAnchor | null => {
  const priced = focusedTextModels([...models])
    .map((model) => ({ model, input: knownTokenPrice(model, 'input') ?? 0, output: knownTokenPrice(model, 'output') ?? 0 }))
    .filter((entry) => entry.input > 0 && entry.output > 0)
    .sort((a, b) => a.output - b.output || a.model.name.localeCompare(b.model.name, undefined, { numeric: true }));
  if (!priced.length) return null;
  const middle = priced[Math.floor((priced.length - 1) / 2)];
  return { key: modelKey(middle.model), name: middle.model.name, input: middle.input, output: middle.output };
};

/** One text model's price per 1M tokens on an axis, in this person's words. */
export const tokenPriceText = (model: CatalogModel, axis: 'input' | 'output', anchor: TextPriceAnchor | null, ctx: CostDisplayContext): TokenPriceWords => {
  if (!ctx.governed) {
    const dollars = modelPrice(model, axis);
    return { text: dollars, compact: dollars };
  }
  const value = knownTokenPrice(model, axis);
  if (value === null) return { text: NOT_REPORTED, compact: NOT_REPORTED };
  if (value === 0) return { text: 'Free', compact: 'Free' };
  if (anchor && anchor.key === modelKey(model)) return { text: BASELINE, compact: 'Baseline' };
  const base = anchor ? (axis === 'input' ? anchor.input : anchor.output) : 0;
  const text = anchor ? relativePrice(value, base, anchor.name) : null;
  const compact = anchor ? relativePrice(value, base) : null;
  // No featured model has both prices to compare with: say it is paid, never a figure.
  return text && compact ? { text, compact } : { text: 'Paid', compact: 'Paid' };
};

/**
 * One model's price on a row of Chat's model picker and suggester (components/chat/ChatModelPicker.tsx,
 * ChatModelSuggester.tsx). A dollar view keeps the catalog's `costLabel` ("$2.00/M out", "$0.039/img"). Anyone else
 * keeps its words that name no money ("Free", "Pricing unavailable", "Token-billed image") and never a figure in
 * dollars: an image model reads as its share per image once that share is known ("≈0.4%/img", else "Uses your
 * usage"), a text model as its output price compared with `anchor` ("about 4×", "Baseline", "Paid" with nothing to
 * compare with). The row's list names the anchor in a caption. Fail closed: any label holding a "$" is replaced.
 */
export const chatModelPriceText = (model: CatalogModel, anchor: TextPriceAnchor | null, ctx: CostDisplayContext): string => {
  const dollars = costLabel(model);
  if (!ctx.governed || !dollars.includes('$')) return dollars;
  if (model.supportsImageOutput && model.pricing.imagePerImage > 0) {
    const share = compactUsageShare(formatCostForUser(model.pricing.imagePerImage, ctx));
    return share ? `${share}/img` : 'Uses your usage';
  }
  return tokenPriceText(model, 'output', anchor, ctx).compact;
};
