// QA scene `chat-home`: Chat's Home as a person sees it, with the real message box in it (nothing sends).
// The real start screen on synthetic chats, boards and comics: at most four "For you" cards, each saying why it is there.

import React from 'react';
import { cn } from '../../../lib/utils';
import { CANVAS_BG, INK } from '../../../components/chat/studioDesign';
import { ChatHome } from '../../../components/chat/ChatHome';
import { StartScreenContext } from '../../../components/chat/StartScreen';
import { COMPOSER, startData, WithBoards } from '../chatHomeFixtures';
import type { QaAppScene } from '../index';

const DATA = startData();

function ChatHomeScene() {
  return (
    <main aria-label="Chat home" className={cn('h-[100dvh] min-w-0 overflow-y-auto', CANVAS_BG, INK)}>
      <h1 className="sr-only">Home</h1>
      <WithBoards>
        <StartScreenContext.Provider value={DATA}>
          <ChatHome composer={COMPOSER} />
        </StartScreenContext.Provider>
      </WithBoards>
    </main>
  );
}

const scene: QaAppScene = { id: 'chat-home', title: 'Chat Home for someone coming back: what they were in the middle of', Scene: ChatHomeScene };
export default scene;
