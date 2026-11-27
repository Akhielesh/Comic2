// QA scene `chat-voice` (fx-chatmodels): Chat as "Talk by voice" opens it, in the real ChatConversation and ChatComposer,
// on synthetic data (nothing reaches the network, nothing listens until a tap, nothing spends).
//
//   ?surface=app&scene=chat-voice
//
// A new voice chat with spoken replies on, answered by a model locked in Settings: the "Tap to talk" sheet over the
// composer (where the browser can listen), the "Speak replies" switch in the toggles row, and the model chip reading
// "Locked · <service>". Under it, one finished exchange, so the reply's action row (Listen among Retry, Copy, .md and
// Branch) is measured beside the ratings on touch. What it checks: the sheet's 96 px mic, "Type instead" and every
// control at 44 px under a coarse pointer, nothing off screen at 320 px, and the reply row's targets apart.

import React, { useState } from 'react';
import { cn } from '../../../lib/utils';
import { CANVAS_BG, INK } from '../../../components/chat/studioDesign';
import { ChatConversation } from '../../../components/chat/ChatConversation';
import type { ChatSession } from '../../../services/chatStorage';
import type { ChatModelFeatures } from '../../../services/chatFeatures';
import type { QaAppScene } from '../index';

const NOW = Date.now();

const SESSION: ChatSession = {
  id: 'qa-chat-voice',
  title: 'Packing for the coast',
  modelId: null,
  modelName: 'Auto',
  source: null,
  autoMode: true,
  reasoningLevel: 'none',
  webSearch: false,
  dreamstreamAccess: false,
  tools: [],
  spokenReplies: true,
  turns: [
    { id: 'qa-voice-u', role: 'user', content: 'What should I pack for two days on the coast?', createdAt: NOW - 120_000 },
    {
      id: 'qa-voice-a',
      role: 'assistant',
      content:
        'For two days by the sea:\n\n- A warm layer and a rain shell — the wind turns quickly.\n- Shoes that can get wet.\n- Sun cream, even when it is grey.\n\nWant a checklist you can tick off?',
      createdAt: NOW - 110_000,
      durationMs: 2400,
      model: 'Steady Model'
    }
  ],
  createdAt: NOW - 120_000,
  updatedAt: NOW - 110_000
};

const LOCKED = { id: 'vendor/steady-model', name: 'Steady Model', source: 'openrouter' };
const FEATURES: ChatModelFeatures = { reasoning: false, webSearch: true, vision: true, structured: false, longContext: false, contextLength: 128_000 };
const noop = () => undefined;

function ChatVoiceScene() {
  const [voiceEntry, setVoiceEntry] = useState(true);
  const [session, setSession] = useState(SESSION);
  return (
    <main aria-labelledby="chat-voice-scene-title" className={cn('min-w-0', CANVAS_BG, INK)}>
      <h1 id="chat-voice-scene-title" className="sr-only">
        Chat by voice
      </h1>
      <div className="flex h-[100dvh] min-h-0 min-w-0 overflow-hidden">
        <ChatConversation
          session={session}
          features={FEATURES}
          busy={false}
          sidebarOpen={false}
          onToggleSidebar={noop}
          onOpenModelPicker={noop}
          lockedModel={LOCKED}
          onSend={noop}
          onStop={noop}
          onBranch={noop}
          onRegenerate={noop}
          onEditUserMessage={noop}
          onSelectVariant={noop}
          onReasoningChange={noop}
          onWebToggle={noop}
          onDreamstreamToggle={noop}
          onToggleConnector={noop}
          mcpServers={[]}
          onToggleMcpServer={noop}
          onRenameTitle={noop}
          suggestModels={[]}
          onStartWithModel={noop}
          voiceEntry={voiceEntry}
          onVoiceEntryDone={() => setVoiceEntry(false)}
          onSpokenRepliesChange={(on) => setSession((s) => ({ ...s, spokenReplies: on }))}
        />
      </div>
    </main>
  );
}

const scene: QaAppScene = { id: 'chat-voice', title: 'Chat by voice: Tap to talk, spoken replies and a locked model', Scene: ChatVoiceScene };
export default scene;
