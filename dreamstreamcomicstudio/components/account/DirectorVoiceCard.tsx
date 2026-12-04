/**
 * "How the Director talks" (docs/features/simple-creation.md § Preferences): the account's voice for Comic Studio's
 * Director — Automatic, Simple, Balanced or Detailed, each with a sample reply. "Start new comics the simple way" waits
 * for SimpleStart (KID-4), the thing it turns on: until then the card shows no switch that does nothing, and the stored
 * `startSimple` field only round-trips. Like Appearance it applies at once, with no Save, and follows the account to every device (services/comicVoicePrefs.ts
 * through cloudSync). A comic can still pick its own voice from the studio's ⋯ menu, or by saying "talk simpler".
 * Rows are 48 px tall under a coarse pointer.
 */
import React, { useId } from 'react';
import { cn } from '../../lib/utils';
import { RADIUS_CONTROL, SECTION_TITLE } from '../chat/studioDesign';
import { VOICE_SAMPLES } from '../../shared/comic/voice';
import { useComicVoicePrefs, type VoicePreference } from '../../services/comicVoicePrefs';

interface Choice {
  value: VoicePreference;
  label: string;
  what: string;
  sample: string;
}

export const VOICE_PREFERENCE_CHOICES: readonly Choice[] = [
  { value: 'auto', label: 'Automatic', what: 'Follows how you write: shorter when you keep it short, more when you ask why.', sample: VOICE_SAMPLES.balanced[0] },
  { value: 'simple', label: 'Simple', what: 'Two short sentences in everyday words. It picks for you and says so.', sample: VOICE_SAMPLES.simple[0] },
  { value: 'balanced', label: 'Balanced', what: 'A few plain sentences, one question at a time.', sample: VOICE_SAMPLES.balanced[1] },
  { value: 'detailed', label: 'Detailed', what: 'Craft words and the reasons behind each choice.', sample: VOICE_SAMPLES.detailed[1] }
];

const ROW = cn(
  'flex w-full cursor-pointer items-start gap-3 border border-[var(--ds-hairline)] px-3 py-2.5 text-left hover:bg-[var(--ds-hover)] coarse:min-h-12',
  'has-[:checked]:border-[var(--ds-ink)] has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-[var(--ds-focus)]',
  RADIUS_CONTROL
);

export function DirectorVoiceCard({ userId, className }: { userId: string | null | undefined; className?: string }): React.ReactElement {
  const [prefs, setPrefs] = useComicVoicePrefs(userId);
  const name = useId();
  const current: VoicePreference = prefs.voice ?? 'auto';
  return (
    <div className={className}>
      <h3 className={SECTION_TITLE}>How the Director talks</h3>
      <p className="text-[length:var(--ds-text-base)] text-[var(--ds-muted)]">
        How long and how plain Comic Studio’s Director is, in every comic. A comic can still choose its own from its ⋯ menu.
      </p>
      <div role="radiogroup" aria-label="How the Director talks" className="mt-3 flex flex-col gap-2">
        {VOICE_PREFERENCE_CHOICES.map((c) => (
          <label key={c.value} className={ROW} data-voice-choice={c.value}>
            <input
              type="radio"
              name={name}
              value={c.value}
              checked={current === c.value}
              onChange={() => setPrefs({ voice: c.value })}
              className="mt-1 size-4 shrink-0 accent-[var(--ds-ink)]"
            />
            <span className="min-w-0 flex-1">
              <span className="block font-semibold text-[var(--ds-ink)]">{c.label}</span>
              <span className="block text-[length:var(--ds-text-sm)] text-[var(--ds-muted)]">{c.what}</span>
              <span className="mt-1 block text-[length:var(--ds-text-sm)] italic text-[var(--ds-ink)]">“{c.sample}”</span>
            </span>
          </label>
        ))}
      </div>
    </div>
  );
}
