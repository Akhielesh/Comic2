// What one standalone image costs, said beside Generate (docs/features/pricing.md § Images workspace).
//
// The same quote path as every comic surface: the person's PriceBook from their price sheet (services/priceSheet.ts,
// read when the workspace opens; the registry list only if that read failed), `jobQuote` on the route's model at the
// size Generate sends, with its references. The thinking Nano Banana bills on top is in the number. Generating is a
// small paid step the person asks for directly, so it starts at once and states its cost here.
//
// Who pays decides the words, through the studio's one formatter (conversation/cost.ts): the person's own key reads
// dollars ("≈ $0.04 an image on your OpenRouter key"); DreamStream's allowance reads a share of the usage for a
// governed person ("≈0.4% of your usage an image") — never dollars, even before their share is known — and dollars
// only for an admin or an exempt account. Muted ink, no colour beside the price. Nothing shows until the route is
// known, and a model with no published price shows nothing rather than a guess.

import React, { useSyncExternalStore } from 'react';
import { getImageModel } from '../../shared/comic/models';
import { registryPriceBook, type SharedPriceBook } from '../../shared/comic/priceBook';
import type { StandaloneRoute, WorkspaceSize } from '../../shared/standaloneImage';
import { UNKNOWN_USAGE_SHARE } from '../../services/costDisplay';
import { priceSheetFor, subscribePriceSheet, usePriceBook } from '../../services/priceSheet';
import { useCostFormat, type CostFormat } from '../comicstudio/conversation/cost';

/**
 * One standalone image's quote for this person: the book's job quote on the route's model ('image': no page check,
 * no comic kind's observed median), × markup unless the person's own key pays. Null when the model has no price.
 */
export const standaloneQuoteUsd = (book: SharedPriceBook, route: Pick<StandaloneRoute, 'model' | 'payer'>, size: WorkspaceSize, refs: number): number | null => {
  const spec = getImageModel(route.model);
  if (!spec) return null;
  const q = book.jobQuote(spec.id, size, 'image', { refs, byok: route.payer === 'personal' });
  return q.usd;
};

const providerName = (p: StandaloneRoute['provider']) => (p === 'openrouter' ? 'OpenRouter' : 'Gemini');

/** References the model's maker bills by the token without saying how many a picture takes: the number leaves them out. */
export const referencesUnpriced = (route: Pick<StandaloneRoute, 'model'>, refs: number): boolean =>
  refs > 0 && getImageModel(route.model)?.perRefUsd === undefined;

/** The sentence (pure): "≈ $0.04 an image on your OpenRouter key" · "≈0.4% of your usage an image" · "Each image uses a little of your usage". */
export const imagePriceWords = (usd: number, route: Pick<StandaloneRoute, 'provider' | 'payer'>, cost: CostFormat, plusRefs = false): { text: string; spoken: string } => {
  const amount = cost.approx(usd);
  if (amount === 'Free') return { text: 'Free', spoken: 'This image is free.' };
  if (amount === UNKNOWN_USAGE_SHARE) return { text: `Each image ${amount}`, spoken: `Each image ${amount}.` };
  const on = route.payer === 'personal' ? ` on your ${providerName(route.provider)} key` : '';
  const refs = plusRefs ? ', plus a little for your references' : '';
  return { text: `${amount} an image${on}${refs}`, spoken: `Each image costs ${cost.spoken(usd)}${on}${refs}.` };
};

export interface ImagePriceProps {
  userId: string;
  route: StandaloneRoute | null;
  size: WorkspaceSize;
  refs: number;
  /** For the Generate button's aria-describedby. */
  id?: string;
}

/**
 * The price line's words for this person, or null while there is nothing to say (the route or the sheet is not known
 * yet, or the model has no price). The workspace points Generate's aria-describedby at the line only when this is set.
 */
export function useImagePrice({ userId, route, size, refs }: Omit<ImagePriceProps, 'id'>): { text: string; spoken: string } | null {
  const book = usePriceBook(userId);
  // The registry's dated list only when the sheet could not be read (never while it is on its way: one true price).
  const failed = useSyncExternalStore(subscribePriceSheet, () => priceSheetFor(userId).failedAt > 0, () => false);
  const cost = useCostFormat({ byok: route?.payer === 'personal' });
  const priced = book ?? (failed ? registryPriceBook() : undefined);
  if (!route || !priced) return null;
  const usd = standaloneQuoteUsd(priced, route, size, refs);
  return usd === null ? null : imagePriceWords(usd, route, cost, referencesUnpriced(route, refs));
}

/** The line itself (nothing when there are no words). */
export const ImagePriceLine: React.FC<{ words: { text: string; spoken: string } | null; id?: string }> = ({ words, id }) =>
  words ? (
    <p className="image-usage image-price" id={id} data-image-price="">
      <span aria-hidden="true" className="tabular-nums">{words.text}</span>
      <span className="sr-only">{words.spoken}</span>
    </p>
  ) : null;

export const ImagePrice: React.FC<ImagePriceProps> = ({ id, ...props }) => {
  const words = useImagePrice(props);
  return <ImagePriceLine words={words} id={id} />;
};

export default ImagePrice;
