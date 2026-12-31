// The one line about who answers this chat and what is left there, for the chip by the model and the line in the side
// panel: a short figure, and the whole sentence for a screen reader and the tooltip.

import { dreamstreamView, keyView } from '../../../services/sourceView';
import { useSourceReading } from '../../../services/sourceBalances';
import { providerShortLabel } from '../../../shared/providers';
import { useOnline } from '../../ds/useOnline';
import { useAnsweringSource, type AnsweringSource } from './chatSources';

export interface SourceSummary {
  kind: 'dreamstream' | 'key';
  /** "DreamStream usage", "OpenRouter key", "Platform key". */
  name: string;
  /** "62%", "$12.40", "••7f2c", "Key refused". */
  figure: string;
  /** The figure is an amount or share that is left. */
  isLeft: boolean;
  /** Not the provider's own figure yet. */
  about: boolean;
  /** Share left, for the small gauge (DreamStream usage only). */
  share: number | null;
  /** The whole sentence. */
  spoken: string;
}

export function summaryOf(source: AnsweringSource, reading: ReturnType<typeof useSourceReading>, online: boolean, now = Date.now()): SourceSummary | null {
  const { payer, allowance, credential, provider, ownerId } = source;
  if (!payer || payer.kind === 'none' || payer.kind === 'unknown') return null;
  if (payer.kind === 'off') {
    const name = providerShortLabel(provider ?? '');
    return { kind: 'key', name, figure: 'Turned off', isLeft: false, about: false, share: null, spoken: `${name} is turned off in Settings` };
  }
  const usage = payer.kind === 'dreamstream' ? dreamstreamView(allowance) : null;
  if (payer.kind === 'dreamstream' && !credential) {
    // Signed out, or the server has not answered: nothing is known, so nothing is said.
    if (!usage?.left) return null;
    return {
      kind: 'dreamstream', name: 'DreamStream usage', figure: usage.left, isLeft: usage.leftWord !== '', about: false, share: usage.limit?.share ?? null,
      spoken: usage.leftWord ? `DreamStream usage, ${usage.left} left` : 'DreamStream usage, no limit'
    };
  }
  if (!credential) return null;
  const view = keyView({ credential, reading, signedIn: ownerId !== null, online, now });
  const own = payer.kind === 'key';
  const label = providerShortLabel(credential.provider);
  const name = own ? `${label} key` : `DreamStream’s ${label} key`;
  const ending = credential.tail ? ` ending in ${credential.tail}` : '';
  const base = { kind: own ? ('key' as const) : ('dreamstream' as const), name: own ? name : 'Platform key', share: null };
  if (view.trouble) {
    return { ...base, figure: 'Key refused', isLeft: false, about: false, spoken: `${name}${ending} was refused` };
  }
  if (view.short) {
    const isLeft = view.left !== null;
    return { ...base, figure: view.short, isLeft, about: isLeft && view.about, spoken: `${name}${ending}, ${isLeft && view.about ? 'about ' : ''}${isLeft ? `${view.short} left` : `${view.used}`}` };
  }
  return { ...base, figure: own ? `••${credential.tail}` : 'No limit', isLeft: false, about: false, spoken: own ? `${name}${ending}` : 'DreamStream usage, no limit' };
}

export function useSourceSummary(): SourceSummary | null {
  const source = useAnsweringSource();
  const reading = useSourceReading(source.credential?.id);
  const online = useOnline();
  return summaryOf(source, reading, online);
}
