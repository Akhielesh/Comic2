// Chat's Home: the start screen with the message box in it. Whatever is written here starts a new chat.
import React from 'react';
import { StartScreen, type StartComposerProps } from './StartScreen';

export interface ChatHomeProps {
  /** The box of the blank chat Home writes in. */
  composer?: StartComposerProps;
}

export const ChatHome: React.FC<ChatHomeProps> = ({ composer }) => (
  <div data-chat-drop="" className="relative flex min-h-full flex-col py-6 sm:px-3 sm:py-10">
    <StartScreen key={composer?.draftId} composer={composer} />
  </div>
);
