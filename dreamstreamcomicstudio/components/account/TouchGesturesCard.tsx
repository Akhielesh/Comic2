/**
 * "Touch" in Preferences: Comic Studio's touch settings, each in its own row, applying at once with no Save and following
 * the account to every device (services/comicVoicePrefs.ts, through cloudSync), like the Director's voice.
 *   - Tap with two fingers to undo (VIS-2; docs/features/direct.md § Undo everywhere): on the page canvas a two-finger tap
 *     undoes and a three-finger tap redoes. On by default (`fingerUndo`).
 *   - Haptics (fn-feel; docs/features/comic-studio-motion.md § Studio feel): a light tap of the vibration motor as you pick
 *     up, snap or drop something and when a page is drawn. On by default (`haptics`); phones with a vibration motor only
 *     (Android), never under the OS reduced-motion setting or Save-Data. While either is on, a line under the switch says
 *     so, so a switch that reads On but does nothing never leaves the person guessing.
 * Each row is 48 px tall under a coarse pointer.
 */
import React, { useId } from 'react';
import { SECTION_TITLE } from '../chat/studioDesign';
import { useComicVoicePrefs } from '../../services/comicVoicePrefs';
import { Switch } from '../ds/Switch';
import { useReducedMotion } from '../ds/useReducedMotion';
import { saveDataOn } from '../comicstudio/mobile/feedback';

/** Why Haptics can't play on this device right now (feedback.ts hapticsAllowed's off states), or null. */
export const hapticsHeldBy = (reduced: boolean, saveData: boolean): string | null =>
  reduced && saveData
    ? 'Off on this device while Reduce motion and Data Saver are on.'
    : reduced
      ? 'Off on this device while Reduce motion is on.'
      : saveData
        ? 'Off on this device while Data Saver is on.'
        : null;

export function TouchGesturesCard({ userId, className }: { userId: string | null | undefined; className?: string }): React.ReactElement {
  const [prefs, setPrefs] = useComicVoicePrefs(userId);
  const fingerId = useId();
  const hapticsId = useId();
  const on = prefs.fingerUndo !== false;
  const haptics = prefs.haptics !== false;
  const held = hapticsHeldBy(useReducedMotion(), saveDataOn());
  return (
    <div className={className}>
      <h3 className={SECTION_TITLE}>Touch</h3>
      <p className="text-[length:var(--ds-text-base)] text-[var(--ds-muted)]">Gestures and feel in Comic Studio, on phones and tablets.</p>
      <div className="mt-3 flex items-start justify-between gap-4 coarse:min-h-12" data-finger-undo={on ? 'on' : 'off'}>
        <label htmlFor={fingerId} className="min-w-0 flex-1 cursor-pointer">
          <span className="block font-semibold text-[var(--ds-ink)]">Tap with two fingers to undo</span>
          <span className="block text-[length:var(--ds-text-sm)] text-[var(--ds-muted)]">Three fingers redo, on the page you’re editing.</span>
        </label>
        <Switch id={fingerId} className="mt-1" checked={on} onCheckedChange={(next) => setPrefs({ fingerUndo: next })} />
      </div>
      <div className="mt-3 flex items-start justify-between gap-4 coarse:min-h-12" data-haptics={haptics ? 'on' : 'off'}>
        <label htmlFor={hapticsId} className="min-w-0 flex-1 cursor-pointer">
          <span className="block font-semibold text-[var(--ds-ink)]">Haptics</span>
          <span className="block text-[length:var(--ds-text-sm)] text-[var(--ds-muted)]">
            A light tap when you pick up, snap or drop something, and when a page is drawn. On Android phones; iPhones show it on screen.
          </span>
          {haptics && held && (
            <span className="mt-1 block text-[length:var(--ds-text-sm)] text-[var(--ds-muted)]" data-testid="haptics-held">
              {held}
            </span>
          )}
        </label>
        <Switch id={hapticsId} className="mt-1" checked={haptics} onCheckedChange={(next) => setPrefs({ haptics: next })} />
      </div>
    </div>
  );
}

export default TouchGesturesCard;
