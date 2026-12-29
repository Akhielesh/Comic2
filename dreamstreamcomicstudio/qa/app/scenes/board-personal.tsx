// QA scene `board-personal`: a board made of the person's own data, on the real board screen (switcher, brief, tiles,
// add sheet), with sample rows that stay on this page.
//
//   ?surface=app&scene=board-personal                              My day: checklist, study, note, dinners, habits
//                                    &space=money | trip | kitchen | study | habits | inbox | investing
//                                    &rows=empty                   the same board before anything is added
//
// The board goes in this page's own storage while the scene is open and what was there comes back after. Nothing
// reaches the network: the tiles read the samples, mail and prices included.

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { cn } from '../../../lib/utils';
import { CANVAS_BG, INK } from '../../../components/chat/studioDesign';
import { DashboardsView } from '../../../components/chat/DashboardsView';
import { SAMPLE_QUOTES, sampleData, sampleMails } from '../../../components/chat/board/boardSamples';
import { HoldingsPreviewContext } from '../../../components/chat/board/data/HoldingsTile';
import { MailPreviewContext } from '../../../components/chat/board/data/MailTile';
import { DatasetPreviewContext, type DatasetPreview } from '../../../components/chat/board/data/parts';
import { PERSONAL_SPACES } from '../../../components/chat/board/personalSpaces';
import type { Board } from '../../../shared/board/types';
import type { Dataset, DatasetKind } from '../../../shared/board/data/types';
import type { QaAppScene } from '../index';

const SPACES = { day: 'space-day', money: 'space-money', trip: 'space-trip', kitchen: 'space-kitchen', study: 'space-study', habits: 'space-health', inbox: 'space-inbox', investing: 'space-investing' } as const;
export type BoardPersonalSpace = keyof typeof SPACES;

const paramOf = (name: string): string | null => (typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get(name));

/** The space as it is made for a person, with ids that stay the same between runs. */
export const personalBoard = (space: BoardPersonalSpace): Board => {
  const from = PERSONAL_SPACES.find((s) => s.id === SPACES[space])!;
  return {
    id: `qa-board-${space}`,
    name: from.name,
    icon: from.icon,
    tiles: from.tiles.map((t, i) => ({ ...t, id: `qa-tile-${i + 1}` })),
    createdAt: new Date().toISOString(),
    ...(from.purpose ? { purpose: from.purpose } : {}),
    ...(from.sections ? { sections: from.sections } : {})
  } as Board;
};

/** This page's storage while the scene is open. */
function WithBoard({ board, children }: { board: Board; children: React.ReactNode }) {
  const [before] = useState(() => {
    const keys: Record<string, string> = { 'ds.dashboards.v2': JSON.stringify({ boards: [board] }), 'ds.dashboards.active.v1': board.id };
    const kept = Object.keys(keys).map((k) => [k, window.localStorage.getItem(k)] as const);
    for (const [k, v] of Object.entries(keys)) window.localStorage.setItem(k, v);
    return kept;
  });
  useEffect(
    () => () => {
      for (const [k, v] of before) {
        if (v === null) window.localStorage.removeItem(k);
        else window.localStorage.setItem(k, v);
      }
    },
    [before]
  );
  return <>{children}</>;
}

function BoardPersonalScene() {
  const [now] = useState(() => new Date());
  const [board] = useState(() => {
    const asked = paramOf('space');
    return personalBoard(asked && asked in SPACES ? (asked as BoardPersonalSpace) : 'day');
  });
  const [empty] = useState(() => paramOf('rows') === 'empty');
  const [data, setData] = useState<Partial<Record<DatasetKind, unknown>>>(() => (empty ? {} : sampleData(now)));
  const latest = useRef(data);
  latest.current = data;
  const preview = useMemo<DatasetPreview>(
    () => ({
      read: (kind) => (data[kind] ? ({ id: kind, kind, title: kind, rev: 1, updatedAt: now.toISOString(), data: data[kind] } as Dataset) : null),
      write: (kind, next) => {
        latest.current = { ...latest.current, [kind]: next };
        setData(latest.current);
      }
    }),
    [data, now]
  );
  const mails = useMemo(() => (empty ? { mails: [], me: [] } : sampleMails(now)), [empty, now]);
  return (
    <main aria-label="Board" className={cn('flex h-[100dvh] min-w-0 flex-col', CANVAS_BG, INK)}>
      <WithBoard board={board}>
        <DatasetPreviewContext.Provider value={preview}>
          <MailPreviewContext.Provider value={mails}>
            <HoldingsPreviewContext.Provider value={SAMPLE_QUOTES}>
              <DashboardsView />
            </HoldingsPreviewContext.Provider>
          </MailPreviewContext.Provider>
        </DatasetPreviewContext.Provider>
      </WithBoard>
    </main>
  );
}

const scene: QaAppScene = { id: 'board-personal', title: 'Board: your own data in tiles (day, money, trip, kitchen, study, habits, inbox, investing)', Scene: BoardPersonalScene };
export default scene;
