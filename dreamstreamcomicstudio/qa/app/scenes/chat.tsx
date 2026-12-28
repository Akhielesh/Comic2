// QA scene `chat` (fx-chatcompose): Chat as a person sees it, in the real ChatSidebar, ChatConversation and
// ChatComposer, on synthetic data (nothing reaches the network: the follow-up suggestions ask /api, which the harness
// answers in-page, and show nothing; nothing spends).
//
//   ?surface=app&scene=chat
//
// A long thread, read to the latest message, and the composer with a filled draft and two attachments (a picture with
// a long file name and a PDF), with DreamStream and one server of the person's own switched on.
// From 768 px the sidebar sits beside the chat, as in the app; on phones the open drawer's panel follows the chat as a
// second screen, so the layout smoke measures its rows too. What it checks: the message box keeps the full width on
// 320-390 px phones (one row of controls under it), every control is 44 px under a coarse pointer, and from 1440 px
// the composer and the message column share one centred reading column.

import React, { useEffect, useState } from 'react';
import { cn } from '../../../lib/utils';
import { CANVAS_BG, INK, SIDEBAR_BG } from '../../../components/chat/studioDesign';
import { ChatSidebar } from '../../../components/chat/ChatSidebar';
import { ChatConversation } from '../../../components/chat/ChatConversation';
import { useFormFactor } from '../../../components/comicstudio/mobile/useFormFactor';
import type { ChatProject, ChatSession, ChatTurn } from '../../../services/chatStorage';
import type { ChatModelFeatures } from '../../../services/chatFeatures';
import type { McpServerConfig } from '../../../apiTypes';
import type { QaAppScene } from '../index';

const HOUR = 3_600_000;
/**
 * The sidebar buckets chats by the real clock (Today, Yesterday, …), so the fixture is dated from it too: from at least
 * three hours into today, so "two hours ago" is today at any hour. Dated from the bare clock, the first two hours after
 * midnight moved that chat to Yesterday, the list gained a heading, and the layout smoke measured another sidebar by
 * night than by day.
 */
const NOW = (() => {
  const now = new Date();
  return Math.max(now.getTime(), new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime() + 3 * HOUR);
})();

const turn = (id: string, role: ChatTurn['role'], content: string, at: number): ChatTurn => ({ id, role, content, createdAt: at });

const THREAD: Array<[ChatTurn['role'], string]> = [
  ['user', 'Help me plan a 40-page comic about the harbour festival. Where do I start?'],
  [
    'assistant',
    'Start with the shape of the day, then the people in it.\n\n1. **Morning** — the boats come in and the stalls open.\n2. **Noon** — the parade, and the lost dog everyone chases.\n3. **Night** — the lanterns, and the one quiet scene on the pier.\n\nWant me to split that into pages?'
  ],
  ['user', 'Yes, split it into pages and tell me how many panels each part needs.'],
  [
    'assistant',
    '| Part | Pages | Panels a page |\n| --- | --- | --- |\n| Morning | 1–12 | 4–5 |\n| Noon | 13–28 | 5–6 |\n| Night | 29–40 | 3–4 |\n\nThe night pages breathe more: fewer, bigger panels.'
  ],
  ['user', 'Can you give me a quick checklist for the lantern pages?'],
  [
    'assistant',
    'A short one:\n\n- One establishing panel of the whole harbour lit up.\n- A close-up of hands lighting a lantern.\n- Keep the dialogue sparse; let the light carry it.\n- End on the pier, two people and the water.\n\n```text\npage 29: wide harbour, lanterns rising\npage 30: hands, flame, faces lit from below\n```'
  ],
  ['user', 'What should the cover look like?'],
  [
    'assistant',
    'The pier at night from low down, the lanterns above, and the lost dog in the corner looking back at the reader. Quiet, warm, a little funny — the whole book in one picture.'
  ]
];

const thread = (): ChatTurn[] => THREAD.map(([role, content], i) => turn(`qa-chat-t${i}`, role, content, NOW - (THREAD.length - i) * 60_000));

const session = (id: string, title: string, at: number, extra: Partial<ChatSession> = {}): ChatSession => ({
  id,
  title,
  modelId: null,
  modelName: 'Auto',
  source: 'openrouter',
  autoMode: true,
  reasoningLevel: 'medium',
  webSearch: false,
  dreamstreamAccess: false,
  tools: [],
  turns: [turn(`${id}-u`, 'user', title, at), turn(`${id}-a`, 'assistant', 'Here is a short answer.', at + 1)],
  createdAt: at,
  updatedAt: at,
  ...extra
});

const ACTIVE = session('qa-chat-active', 'Harbour festival comic', NOW - 5 * 60_000, { turns: thread(), dreamstreamAccess: true, mcpServers: ['qa-mcp'] });
const SESSIONS: ChatSession[] = [
  ACTIVE,
  session('qa-chat-2', 'Lantern colours', NOW - 2 * HOUR),
  session('qa-chat-3', 'Names for the dog', NOW - 26 * HOUR),
  session('qa-chat-4', 'Pier sketches', NOW - 4 * 24 * HOUR, { projectId: 'qa-project' }),
  session('qa-chat-5', 'Festival research', NOW - 20 * 24 * HOUR)
];
const PROJECTS: ChatProject[] = [{ id: 'qa-project', name: 'Harbour book', icon: 'folder', color: 'blue', createdAt: NOW - 30 * 24 * HOUR, updatedAt: NOW - 4 * 24 * HOUR }];

const FEATURES: ChatModelFeatures = { reasoning: true, webSearch: true, vision: true, structured: true, longContext: true, contextLength: 200_000 };
const MCP: McpServerConfig[] = [{ id: 'qa-mcp', name: 'Notes server', url: 'https://mcp.example.test' }];

const DRAFT = 'Now write the first page of the night part: the harbour, the lanterns going up, and the two of them on the pier';

/** A small picture as a data URL (no network): a grey card with a light sky band. */
const PICTURE =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent("<svg xmlns='http://www.w3.org/2000/svg' width='112' height='112'><rect width='112' height='112' fill='gray'/><rect width='112' height='40' fill='silver'/></svg>");
const ATTACHMENTS = [
  { name: 'reference-photo-with-a-long-file-name-for-the-harbour-pier.svg', mimeType: 'image/svg+xml', kind: 'image', dataUrl: PICTURE },
  { name: 'festival-brief.pdf', mimeType: 'application/pdf', kind: 'document', dataUrl: 'data:application/pdf;base64,JVBERi0xLjQK' }
] as const;

const noop = () => undefined;

function ChatScene() {
  const wide = useFormFactor().width >= 768;
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [seed, setSeed] = useState(DRAFT);

  // The composer listens for `dreamstream:attach` in its own effect (a child's effects run first), so the two files land
  // in the draft exactly as the Library's "Use in chat" hands one over.
  useEffect(() => {
    for (const detail of ATTACHMENTS) window.dispatchEvent(new CustomEvent('dreamstream:attach', { detail }));
  }, []);

  const sidebar = (
    <ChatSidebar
      sessions={SESSIONS}
      projects={PROJECTS}
      activeId={ACTIVE.id}
      hasMemory
      view="chat"
      userName="Rowan"
      userEmail="rowan@example.test"
      onSelect={noop}
      onNew={noop}
      onDelete={noop}
      onRename={noop}
      onMoveToProject={noop}
      onNewProject={noop}
      onEditProject={noop}
      onDeleteProject={noop}
      onEditMemory={noop}
      onBack={noop}
      onOpenSearch={noop}
      onOpenLibrary={noop}
      onOpenDashboards={noop}
      onOpenGallery={noop}
      onOpenTools={noop}
    />
  );

  return (
    <main aria-labelledby="chat-scene-title" className={cn('min-w-0', CANVAS_BG, INK)}>
      <h1 id="chat-scene-title" className="sr-only">
        Chat
      </h1>
      <div className="flex h-[100dvh] min-h-0 min-w-0 overflow-hidden">
        {wide && sidebarOpen && sidebar}
        <ChatConversation
          session={ACTIVE}
          features={FEATURES}
          busy={false}
          sidebarOpen={sidebarOpen}
          onToggleSidebar={() => setSidebarOpen((v) => !v)}
          onOpenModelPicker={noop}
          onSend={noop}
          seedText={seed}
          onSeedConsumed={() => setSeed('')}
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
      {/* Phones: the drawer's panel as the open drawer shows it (the app floats it over the chat). */}
      {!wide && sidebarOpen && (
        <section aria-label="Chats" className={cn('flex h-[100dvh] min-w-0 border-t border-[var(--ds-hairline)]', SIDEBAR_BG)}>
          {sidebar}
        </section>
      )}
    </main>
  );
}

const scene: QaAppScene = { id: 'chat', title: 'Chat: composer with a draft, the thread and the sidebar', Scene: ChatScene };
export default scene;
