// QA scene `chat-sources`: what is left on the source that answers a chat, in every state, with the real components on
// synthetic data (no network, no spend).
//
//   ?surface=app&scene=chat-sources            every state of the chip, the side panel's line and the low-balance line
//   ?surface=app&scene=chat-sources&list=own   the list for a person with several keys (also: admin, trouble, out)
//
// What it checks: the chip fits beside a model's name at 320 px, one row shape for every source, a balance in plain
// ink, and words for each reason a figure is missing.

import React, { useEffect, useState } from 'react';
import { ChatModelChip } from '../../../components/chat/ChatModelChip';
import { CANVAS_BG, INK, OVERLINE, SECTION_CARD } from '../../../components/chat/studioDesign';
import { CHAT_COLUMN } from '../../../components/chat/chatColumn';
import { Button } from '../../../components/ds/Button';
import { closeChatSources, openChatSources, publishChatSource, useChatSourceState } from '../../../components/usage/sources/chatSources';
import { LowBalanceLine } from '../../../components/usage/sources/LowBalanceLine';
import { SourceChip, SourcesLine } from '../../../components/usage/sources/SourceChip';
import { SourcesSheet } from '../../../components/usage/sources/SourcesSheet';
import { cn } from '../../../lib/utils';
import { addKey, clearAllKeys, setActiveKey } from '../../../services/apiKeys';
import { setProviderEnabled } from '../../../services/sourceGovernance';
import { credentialId, listSourceCredentials, noteSpend, seedReading } from '../../../services/sourceBalances';
import { publishAllowanceStatus, type AllowanceStatus } from '../../../services/usageAllowance';
import type { ProviderBalanceReport } from '../../../shared/providerBalances';
import type { QaAppScene } from '../index';

const OWNER = 'qa-owner';
const noop = () => undefined;
type Case = 'usage' | 'own' | 'counted' | 'low' | 'out' | 'trouble' | 'admin';
const CASES: Record<Case, string> = {
  usage: 'DreamStream usage', own: 'Own key', counted: 'After an answer', low: 'About to run out', out: 'Run out', trouble: 'Turned off', admin: 'Admin'
};

const usage = (over: Partial<AllowanceStatus> = {}): AllowanceStatus => ({
  enabled: true, governed: true, pctUsed: 38, pctLeft: 62, exhausted: false, crossed: [30], resetsAt: '2026-02-01T00:00:00Z',
  friendlyUnits: { standardPages: 40, draftPages: 80, pctPerStandardPage: 1.46, label: 'about 40 standard comic pages left' },
  usePlatformAllowance: true, byokFallbackMode: 'ask', byokAvailable: false, ...over
});
const openrouter = (remaining: number, minutes = 5): ProviderBalanceReport => ({
  provider: 'openrouter', status: 'reported', checkedAt: Date.now() - minutes * 60_000,
  accountBalances: [{ currency: 'USD', remaining: remaining + 20 }],
  keyQuotaUsd: { limit: 25, remaining, usage: 25 - remaining, usedToday: 0.42, resets: 'monthly' }
});

function set(kind: Case) {
  clearAllKeys();
  setProviderEnabled('openrouter', true);
  publishAllowanceStatus(usage(kind === 'admin' ? { governed: false } : {}));
  if (kind === 'usage') return;
  if (kind === 'admin') {
    seedReading(credentialId('openrouter', 'platform'), openrouter(18.2), OWNER);
    seedReading(credentialId('deepseek', 'platform'), { provider: 'deepseek', status: 'reported', checkedAt: Date.now() - 9 * 60_000, accountBalances: [{ currency: 'USD', remaining: 41.07 }], keyQuotaUsd: null }, OWNER);
    return;
  }
  const home = addKey({ provider: 'openrouter', label: 'Home', key: 'qa-demo-openrouter-one-7f2c' });
  addKey({ provider: 'openrouter', label: 'Work laptop and everything else', key: 'qa-demo-openrouter-two-91ab' });
  addKey({ provider: 'anthropic', key: 'qa-demo-anthropic-c0de' });
  addKey({ provider: 'minimax', key: 'qa-demo-minimax-55e1' });
  setActiveKey(home.id);
  const id = (tail: string) => listSourceCredentials().find((c) => c.tail === tail)!.id;
  const left = kind === 'low' ? 0.61 : kind === 'out' ? 0 : 12.4;
  seedReading(id('7f2c'), openrouter(left), OWNER);
  seedReading(id('91ab'), openrouter(3.05, 12), OWNER);
  seedReading(id('55e1'), { provider: 'minimax', status: 'reported', checkedAt: Date.now() - 60_000, accountBalances: null, keyQuotaUsd: null, planQuotas: [{ label: 'general current window', remainingPercent: 71 }, { label: 'general weekly', remainingPercent: 88 }] }, OWNER);
  if (kind === 'counted') noteSpend(id('7f2c'), 'openrouter', 0.034);
  if (kind === 'low') for (const usd of [0.07, 0.05, 0.06]) noteSpend(id('7f2c'), 'openrouter', usd);
  if (kind === 'trouble') setProviderEnabled('openrouter', false);
}

// Not ChatSourcesHost: it asks the server for DreamStream usage, and a scene never does. With no session here, every
// other read ends before a request.
const List = () => (useChatSourceState().open ? <SourcesSheet onClose={closeChatSources} onPickModel={noop} /> : null);

function ChatSourcesScene() {
  const wanted = new URLSearchParams(window.location.search).get('list') as Case | null;
  const [kind, setKind] = useState<Case>(wanted && wanted in CASES ? wanted : 'own');
  const [ready, setReady] = useState(false);
  useEffect(() => {
    set(kind);
    publishChatSource({ provider: 'openrouter', ownerId: OWNER, admin: kind === 'admin' });
    setReady(true);
    if (wanted) openChatSources();
    return () => { clearAllKeys(); setProviderEnabled('openrouter', true); };
  }, [kind, wanted]);
  return (
    <main aria-labelledby="chat-sources-title" className={cn('min-h-[100dvh] min-w-0 px-3 py-6 sm:px-4', CANVAS_BG, INK)}>
      <h1 id="chat-sources-title" className="sr-only">What is left on the source that answers</h1>
      <div className={cn(CHAT_COLUMN, 'space-y-8')}>
        <div className="flex flex-wrap gap-2">
          {(Object.keys(CASES) as Case[]).map((c) => <Button key={c} size="sm" variant={c === kind ? 'default' : 'outline'} aria-pressed={c === kind} onClick={() => setKind(c)}>{CASES[c]}</Button>)}
        </div>
        {ready ? (
          <>
            <List />
            <section aria-label="Message box" className="space-y-2">
              <h2 className={OVERLINE}>Beside the model</h2>
              <LowBalanceLine />
              <div className={cn(SECTION_CARD, 'flex items-center gap-1 p-2')}>
                <span className="flex min-w-0 flex-1"><div className="flex min-w-0 max-w-full items-center gap-0.5"><ChatModelChip modelId="fixture/large" modelName="Fixture Large Preview" source="openrouter" onClick={noop} /><SourceChip /></div></span>
                <Button size="sm">Send</Button>
              </div>
            </section>
            <section aria-label="Side panel" className="max-w-[17.5rem] space-y-2">
              <h2 className={OVERLINE}>In the side panel</h2>
              <div className={cn(SECTION_CARD, 'p-2')}><SourcesLine /></div>
            </section>
          </>
        ) : null}
      </div>
    </main>
  );
}

const scene: QaAppScene = { id: 'chat-sources', title: 'Chat: what is left on each source', Scene: ChatSourcesScene };
export default scene;
