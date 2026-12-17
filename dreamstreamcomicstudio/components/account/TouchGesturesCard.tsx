/**
 * "Touch" in Preferences (VIS-2; docs/features/direct.md § Undo everywhere): on Comic Studio's page canvas a two-finger
 * tap undoes and a three-finger tap redoes. On by default; like the Director's voice it applies at once, with no Save,
 * and follows the account to every device (services/comicVoicePrefs.ts fingerUndo, through cloudSync). The switch has
 * its own row, so the next touch settings (Haptics) sit beside it. The row is 48 px tall under a coarse pointer.
 */
import React, { useId } from 'react';
import { SECTION_TITLE } from '../chat/studioDesign';
import { useComicVoicePrefs } from '../../services/comicVoicePrefs';
import { Switch } from '../ds/Switch';

export function TouchGesturesCard({ userId, className }: { userId: string | null | undefined; className?: string }): React.ReactElement {
  const [prefs, setPrefs] = useComicVoicePrefs(userId);
  const fingerId = useId();
  const on = prefs.fingerUndo !== false;
  return (
    <div className={className}>
      <h3 className={SECTION_TITLE}>Touch</h3>
      <p className="text-[length:var(--ds-text-base)] text-[var(--ds-muted)]">Gestures on Comic Studio’s page canvas, on phones and tablets.</p>
      <div className="mt-3 flex items-start justify-between gap-4 coarse:min-h-12" data-finger-undo={on ? 'on' : 'off'}>
        <label htmlFor={fingerId} className="min-w-0 flex-1 cursor-pointer">
          <span className="block font-semibold text-[var(--ds-ink)]">Tap with two fingers to undo</span>
          <span className="block text-[length:var(--ds-text-sm)] text-[var(--ds-muted)]">Three fingers redo, on the page you’re editing.</span>
        </label>
        <Switch id={fingerId} className="mt-1" checked={on} onCheckedChange={(next) => setPrefs({ fingerUndo: next })} />
      </div>
    </div>
  );
}

export default TouchGesturesCard;
