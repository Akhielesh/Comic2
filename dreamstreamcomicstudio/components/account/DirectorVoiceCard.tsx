/**
 * "How the Director talks" (docs/features/simple-creation.md § Preferences): the account's voice for Comic Studio's
 * Director — Automatic, Simple, Balanced or Detailed, each with a sample reply. Like Appearance it applies at once, with no
 * Save, and follows the account to every device (services/comicVoicePrefs.ts
 * through cloudSync). A comic can still pick its own voice from the studio's ⋯ menu, or by saying "talk simpler".
 * "Fix my typing" (KID-5, docs/features/voice-dictation.md § Typing help) is for everyone, on unless turned off: small
 * typos fixed on the device after a pause, in the studio's box and New comic's.
 * Rows are 48 px tall under a coarse pointer.
 */
import React, { useId } from 'react';
import { cn } from '../../lib/utils';
import { RADIUS_CONTROL, SECTION_TITLE } from '../chat/studioDesign';
import { VOICE_SAMPLES } from '../../shared/comic/voice';
import { useComicVoicePrefs, type VoicePreference } from '../../services/comicVoicePrefs';
import { Switch } from '../ds/Switch';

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
  const typingId = useId();
  const current: VoicePreference = prefs.voice ?? 'auto';
  const typingHelp = prefs.typingHelp !== false;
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
      <div className="mt-4 flex items-start justify-between gap-4 border-t border-[var(--ds-hairline-soft)] pt-4" data-typing-help={typingHelp ? 'on' : 'off'}>
        <label htmlFor={typingId} className="min-w-0 flex-1 cursor-pointer">
          <span className="block font-semibold text-[var(--ds-ink)]">Fix my typing</span>
          <span className="block text-[length:var(--ds-text-sm)] text-[var(--ds-muted)]">
            Fixes small typos after you pause, with Undo. It works on this device; your words are not sent anywhere to check.
          </span>
        </label>
        <Switch id={typingId} className="mt-1" checked={typingHelp} onCheckedChange={(on) => setPrefs({ typingHelp: on })} />
      </div>
    </div>
  );
}
