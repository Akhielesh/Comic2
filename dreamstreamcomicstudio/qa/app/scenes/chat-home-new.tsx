// QA scene `chat-home-new`: Chat's Home as a person sees it, with the real message box in it (nothing sends).
// The same screen with nothing on the device: no "For you", and each starter says what comes back.

import React from 'react';
import { cn } from '../../../lib/utils';
import { CANVAS_BG, INK } from '../../../components/chat/studioDesign';
import { ChatHome } from '../../../components/chat/ChatHome';
import { StartScreenContext } from '../../../components/chat/StartScreen';
import { COMPOSER, startData } from '../chatHomeFixtures';
import type { QaAppScene } from '../index';

const DATA = startData({ sessions: [], comics: [] });

function ChatHomeNewScene() {
  return (
    <main aria-label="Chat home" className={cn('h-[100dvh] min-w-0 overflow-y-auto', CANVAS_BG, INK)}>
      <h1 className="sr-only">Home</h1>
      <StartScreenContext.Provider value={DATA}>
        <ChatHome composer={COMPOSER} />
      </StartScreenContext.Provider>
    </main>
  );
}

const scene: QaAppScene = { id: 'chat-home-new', title: 'Chat Home for a new person: a way in for each need', Scene: ChatHomeNewScene };
export default scene;
