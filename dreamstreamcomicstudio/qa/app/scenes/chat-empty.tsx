// QA scene `chat-empty` (fx-chatcompose): a brand-new chat as a person first sees it, in the real ChatConversation and
// ChatComposer on synthetic data (nothing reaches the network, nothing spends).
//
//   ?surface=app&scene=chat-empty
//
// The welcome (the sparkle tile, "Chat Studio", the four suggestions and "Not sure which model?") over an empty
// composer with every toggle it can show: Reasoning, DreamStream and one MCP server. On a short screen (a 320×568
// phone, a phone on its side at 852×393) the welcome is taller than the thread: it must start at the top of the thread
// and scroll, never centre itself so far that its top sits above the scroller where nothing can reach it. The layout
// smoke measures it at every app-scene size, and tests/e2e/chat.responsive.spec.ts checks that its top is in reach.

import React from 'react';
import { cn } from '../../../lib/utils';
import { CANVAS_BG, INK } from '../../../components/chat/studioDesign';
import { ChatConversation } from '../../../components/chat/ChatConversation';
import type { ChatSession } from '../../../services/chatStorage';
import type { ChatModelFeatures } from '../../../services/chatFeatures';
import type { McpServerConfig } from '../../../apiTypes';
import type { QaAppScene } from '../index';

const NOW = Date.now();

const EMPTY: ChatSession = {
  id: 'qa-chat-empty',
  title: 'New chat',
  modelId: null,
  modelName: 'Auto',
  source: 'openrouter',
  autoMode: true,
  reasoningLevel: 'medium',
  webSearch: false,
  dreamstreamAccess: false,
  tools: [],
  turns: [],
  createdAt: NOW,
  updatedAt: NOW
};

const FEATURES: ChatModelFeatures = { reasoning: true, webSearch: true, vision: true, structured: true, longContext: true, contextLength: 200_000 };
const MCP: McpServerConfig[] = [{ id: 'qa-mcp', name: 'Notes server', url: 'https://mcp.example.test' }];

const noop = () => undefined;

function ChatEmptyScene() {
  return (
    <main aria-labelledby="chat-empty-scene-title" className={cn('min-w-0', CANVAS_BG, INK)}>
      <h1 id="chat-empty-scene-title" className="sr-only">
        New chat
      </h1>
      <div className="flex h-[100dvh] min-h-0 min-w-0 overflow-hidden">
        <ChatConversation
          session={EMPTY}
          features={FEATURES}
          busy={false}
          sidebarOpen={false}
          onToggleSidebar={noop}
          onOpenModelPicker={noop}
          onSend={noop}
          onStop={noop}
          onBranch={noop}
          onRegenerate={noop}
          onEditUserMessage={noop}
          onSelectVariant={noop}
          onReasoningChange={noop}
          onDreamstreamToggle={noop}
          onToggleConnector={noop}
          mcpServers={MCP}
          onToggleMcpServer={noop}
          onRenameTitle={noop}
          suggestModels={[]}
          onStartWithModel={noop}
        />
      </div>
    </main>
  );
}

const scene: QaAppScene = { id: 'chat-empty', title: 'Chat: a new chat, with the welcome over an empty composer', Scene: ChatEmptyScene };
export default scene;
