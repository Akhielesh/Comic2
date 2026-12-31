// The first-comic coach's tips inside the page editor (docs/features/first-comic-coach.md; fn-coach). The editor is a
// full-screen dialog over the studio, so the coach row under the header is covered while it is open: the tips about
// balloons and about fixing one panel, which can only be used there, show in the editor's own one-time hint slot
// (PageEditor's canvas hint, or the top of the side sheet on a landscape phone), at the editor's layer, one at a time, and
// Got it marks the tip seen like the row's. The studio shell provides
// it (useCoach's editorTip); outside a studio (the Gallery, a QA scene, a test) there is none.

import { createContext, useContext } from 'react';
import type { CoachTipId } from '../../../services/comicVoicePrefs';

export interface EditorCoachTip {
  id: CoachTipId;
  /** Its words, already in the coach's voice. */
  text: string;
  /** Got it: seen on every device. */
  dismiss(): void;
}

export const EditorCoachTipContext = createContext<EditorCoachTip | null>(null);

/** The coach tip due inside the page editor now, if any. */
export const useEditorCoachTip = (): EditorCoachTip | null => useContext(EditorCoachTipContext);
