// The ⋯ menu's "How I talk" group (docs/features/simple-creation.md § Choosing a voice): Talk simpler, More detail and
// Automatic, as menuitemradio rows. Each sets this comic's own choice (doc.settings.voice) with a free settings patch —
// the same choice "talk simpler" said in the conversation sets. Automatic clears it, so the account's Preferences and
// how the person writes decide again. Nothing shows while COMIC_SIMPLE is off for this person (the voice is then always
// balanced, so a choice would change nothing).

import React from 'react';
import { AlignLeft, MessageCircle, Wand2 } from 'lucide-react';
import { simpleOn, type StudioCaps } from '../../../shared/comic/capabilities';
import type { ComicDoc } from '../../../shared/comic/doc';
import type { DocOp } from '../../../shared/comic/ops';
import type { VoiceChoice } from '../../../shared/comic/voice';
import type { MenuRow } from '../mobile/shell/CompactHeaderMenu';

export const VOICE_MENU_GROUP = 'How I talk';

/** The settings patch a row sends: `null` clears the comic's choice (Automatic). */
export const voiceChoiceOp = (voice: VoiceChoice | null): DocOp => ({ op: 'settings', patch: { voice } as unknown as ComicDoc['settings'] });

export const voiceMenuRows = (o: {
  caps: StudioCaps | null | undefined;
  choice: VoiceChoice | null | undefined;
  set: (voice: VoiceChoice | null) => void;
}): MenuRow[] => {
  if (!simpleOn(o.caps)) return [];
  const row = (id: string, label: string, hint: string, icon: React.ReactNode, voice: VoiceChoice | null, checked: boolean): MenuRow => ({
    id,
    label,
    hint,
    icon,
    radio: { group: VOICE_MENU_GROUP, checked },
    onSelect: () => o.set(voice)
  });
  return [
    row('voice-simple', 'Talk simpler', 'Short and in everyday words', <MessageCircle className="h-4 w-4" />, 'simple', o.choice === 'simple'),
    row('voice-detailed', 'More detail', 'Craft words and the reasons why', <AlignLeft className="h-4 w-4" />, 'detailed', o.choice === 'detailed'),
    row('voice-auto', 'Automatic', 'Follows your Preferences and how you write', <Wand2 className="h-4 w-4" />, null, !o.choice)
  ];
};
