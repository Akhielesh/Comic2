// Synthetic data for the Chat Home and Library scenes: a week of chats, two boards, three comics and the files in them.
// Nothing here reaches the network. The boards go in this page's own storage while a scene is open, because the start
// screen and the Library read them from the device, as in the app.

import React, { useEffect, useState } from 'react';
import type { StartComposerProps, StartScreenData } from '../../components/chat/StartScreen';
import type { ChatAttachment, ChatSession, ChatTurn } from '../../services/chatStorage';
import type { Project } from '../../types';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const NOW = Date.now();
const iso = (days: number): string => {
  const d = new Date(NOW + days * DAY);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const noop = () => undefined;

/** A small drawn picture: a sky, a sun and hills, in two colours. */
export const art = (sky: string, land: string, w = 600, h = 600): string =>
  `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}"><rect width="${w}" height="${h}" fill="${sky}"/><circle cx="${w * 0.72}" cy="${h * 0.3}" r="${w * 0.13}" fill="#fff" opacity=".85"/><path d="M0 ${h * 0.72} Q${w * 0.25} ${h * 0.5} ${w * 0.5} ${h * 0.7} T${w} ${h * 0.62} V${h} H0Z" fill="${land}"/><path d="M0 ${h * 0.86} Q${w * 0.35} ${h * 0.7} ${w * 0.7} ${h * 0.85} T${w} ${h * 0.82} V${h} H0Z" fill="${land}" opacity=".6"/></svg>`
  )}`;

let n = 0;
const turn = (role: ChatTurn['role'], content: string, at: number, extra: Partial<ChatTurn> = {}): ChatTurn => ({ id: `qa-home-t${(n += 1)}`, role, content, createdAt: at, ...extra });
const file = (name: string, mimeType: string, dataUrl: string): ChatAttachment => ({ id: `qa-home-a${(n += 1)}`, name, mimeType, kind: mimeType.startsWith('image/') ? 'image' : 'document', dataUrl });
const chat = (id: string, title: string, at: number, turns: ChatTurn[]): ChatSession => ({
  id,
  title,
  modelId: null,
  modelName: 'Auto',
  source: 'openrouter',
  autoMode: true,
  reasoningLevel: 'none',
  webSearch: false,
  dreamstreamAccess: false,
  tools: [],
  turns,
  createdAt: at,
  updatedAt: at
});

const CSV = `data:text/csv;base64,${typeof btoa === 'function' ? btoa('date,shop,amount\n2026-12-01,Grocer,42\n'.repeat(400)) : ''}`;

export const SESSIONS: ChatSession[] = [
  chat('qa-home-lisbon', 'Four days in Lisbon in spring', NOW - 2 * DAY, [
    turn('user', 'Plan four days in Lisbon. We like food and walking.', NOW - 2 * DAY, { attachments: [file('Hotel booking.pdf', 'application/pdf', 'data:application/pdf;base64,JVBERi0xLjQK')] }),
    turn('assistant', 'Here is a plan.', NOW - 2 * DAY, { artifacts: [{ type: 'itinerary', data: { title: 'Lisbon on foot', destination: 'Lisbon', startDate: iso(12), endDate: iso(15), days: [] } }] })
  ]),
  chat('qa-home-spend', 'Where the money went in December', NOW - 20 * HOUR, [
    turn('user', 'Group this by category', NOW - 20 * HOUR, { attachments: [file('december-card-statement-export-final.csv', 'text/csv', CSV), file('Receipt from the hardware shop.jpg', 'image/jpeg', art('#d9d2c4', '#8a7d68', 480, 640))] }),
    turn('assistant', 'Which account should I leave out?', NOW - 20 * HOUR, { artifacts: [{ type: 'clarify', data: { questions: [] } }] })
  ]),
  chat('qa-home-bread', 'Sourdough that does not collapse', NOW - 4 * DAY, [
    turn('user', 'What went wrong here?', NOW - 4 * DAY, { attachments: [file('Loaf, take three.jpg', 'image/jpeg', art('#e8c79a', '#8f5a2b', 640, 480))] }),
    turn('assistant', 'The dough was under-proofed.', NOW - 4 * DAY)
  ]),
  chat('qa-home-poster', 'A poster for the harbour festival', NOW - 6 * DAY, [
    turn('user', 'Draw a poster of the harbour at dusk', NOW - 6 * DAY),
    turn('assistant', 'Here are three.', NOW - 6 * DAY, {
      artifacts: [
        { type: 'generated_image', data: { url: art('#f2a65a', '#27476e'), prompt: 'Harbour at dusk, lanterns over the water' } },
        { type: 'generated_image', data: { url: art('#6a4c93', '#1b1b3a'), prompt: 'Harbour at night, one boat coming in' } },
        { type: 'generated_image', data: { url: art('#8ecae6', '#219ebc'), prompt: 'Harbour in the morning, gulls' } }
      ]
    })
  ])
];

const comic = (id: string, name: string, at: number, state: Record<string, unknown>): Project =>
  ({ id, name, createdAt: at - 9 * DAY, updatedAt: at, isPublic: false, state: { panels: [], ...state } }) as unknown as Project;

export const COMICS: Project[] = [
  comic('qa-home-c1', 'The lighthouse keeper who was afraid of the dark', NOW - DAY, { coverImageUrl: art('#264653', '#e9c46a', 480, 720), panels: [{ imageUrl: 'x' }, { imageUrl: 'x' }, { imageUrl: 'x' }, {}, {}, {}, {}, {}] }),
  comic('qa-home-c2', 'Lost dog, found parade', NOW - 5 * DAY, { coverImageUrl: art('#ffb4a2', '#6d6875', 480, 720), panels: [{ imageUrl: 'x' }] }),
  comic('qa-home-c3', 'Untitled space thing', NOW - 11 * DAY, { panels: [{}, {}] })
];

const BOARDS = [
  { id: 'qa-home-b1', name: 'Morning', tiles: [{ id: 't1', tool: 'get_weather', args: {}, label: 'Weather' }, { id: 't2', tool: 'get_news', args: {}, label: 'News' }, { id: 't3', tool: 'gmail_unread', args: {}, label: 'Unread email' }], createdAt: iso(-20), updatedAt: iso(-1) },
  { id: 'qa-home-b2', name: 'Rent or buy', tiles: [{ id: 't4', tool: 'render_chart', args: {}, label: 'Cost over ten years' }], createdAt: iso(-9), updatedAt: iso(-8) }
];
const BOARD_KEYS = { 'ds.dashboards.v1': JSON.stringify(BOARDS), 'ds.dashboards.active.v1': 'qa-home-b1' };

/** Put the sample boards in this page's storage while the scene is open; what was there comes back after. */
export function WithBoards({ children }: { children: React.ReactNode }) {
  const [before] = useState(() => {
    const kept = Object.keys(BOARD_KEYS).map((k) => [k, window.localStorage.getItem(k)] as const);
    for (const [k, v] of Object.entries(BOARD_KEYS)) window.localStorage.setItem(k, v);
    return kept;
  });
  useEffect(
    () => () => {
      for (const [k, v] of before) v === null ? window.localStorage.removeItem(k) : window.localStorage.setItem(k, v);
    },
    [before]
  );
  return <>{children}</>;
}

export const startData = (over: Partial<StartScreenData> = {}): StartScreenData => ({ userName: 'Rowan Ash', sessions: SESSIONS, comics: COMICS, onOpenChat: noop, ...over });

export const COMPOSER: StartComposerProps = {
  draftId: 'qa-home-blank',
  busy: false,
  features: { reasoning: true, webSearch: true, vision: true, structured: true, longContext: true, contextLength: 200_000 },
  reasoningLevel: 'none',
  dreamstreamAccess: false,
  enabledTools: [],
  toolsSupported: true,
  mcpServers: [],
  enabledMcpServers: [],
  onReasoningChange: noop,
  onDreamstreamToggle: noop,
  onToggleConnector: noop,
  onToggleMcpServer: noop,
  onSend: noop,
  onStop: noop
};
