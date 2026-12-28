// Gallery demos (Settings → Gallery → Comic Studio) for the pieces every board page is laid out with
// (board/boardLayout.tsx) and for a stored picture's four moments (board/Picture.tsx): waiting on the comic's own
// colour, a smaller copy standing in, shown, and lost with Try again. Shown wide and in a narrow pane, since the pieces
// answer to the pane. Synthetic only: the pictures are drawn here and nothing is fetched or spent.

import React from 'react';
import { ART_PLACEHOLDER } from '../../chat/studioDesign';
import { BoardHead, BoardPage, BoardSplit, Fact, FactList, PictureCard, PictureWall, artTint } from './boardLayout';
import { HeldImage, type PictureSource } from './Picture';
import { cx } from './ui';

const PALETTE = ['#2f4858', '#d1495b', '#edae49'];
const drawn = (sky: string, hill: string) =>
  `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 160"><rect width="120" height="160" fill="${sky}"/><circle cx="84" cy="44" r="16" fill="ivory"/><path d="M0 120 Q40 80 70 112 T120 100 V160 H0 Z" fill="${hill}"/></svg>`)}`;

const source = (patch: Partial<PictureSource>): PictureSource => ({ lost: false, attempt: 0, retry: () => undefined, onLoad: () => undefined, onError: () => undefined, ...patch });

const PICTURES: { name: string; line: string; source: PictureSource }[] = [
  { name: 'Mina', line: 'Shown once it is decoded', source: source({ src: drawn('steelblue', 'darkslategray') }) },
  { name: 'Otto', line: 'A smaller copy stands in while the large one arrives', source: source({ standIn: drawn('indianred', 'maroon') }) },
  { name: 'The harbour', line: 'Waiting, on the comic’s own colour', source: source({}) },
  { name: 'Page 7', line: 'The file is gone: said once, with a way back', source: source({ lost: true }) }
];

const Wall: React.FC = () => (
  <PictureWall min={150} label="A stored picture’s moments">
    {PICTURES.map((picture) => (
      <PictureCard
        key={picture.name}
        label={picture.name}
        title={picture.name}
        openLabel={`Open ${picture.name}`}
        onOpen={() => undefined}
        lines={<p>{picture.line}</p>}
        picture={
          <span className={cx('relative z-[1] block overflow-hidden rounded-xl border border-[var(--ds-hairline)]', !picture.source.lost && 'pointer-events-none')} style={{ aspectRatio: '3 / 4', ...artTint(PALETTE, picture.name) }}>
            <HeldImage source={picture.source} alt={picture.name} fit="cover" />
          </span>
        }
      />
    ))}
  </PictureWall>
);

const Subject: React.FC = () => (
  <BoardSplit
    asideLabel="Facts"
    aside={
      <>
        <BoardHead title="Mina" note="Lead" />
        <FactList label="About Mina">
          <Fact label="Role">
            <p className="px-2 py-1.5 text-[13.5px]">Harbour pilot</p>
          </Fact>
          <Fact label="Look" hint="Used the next time she is drawn.">
            <p className="px-2 py-1.5 text-[13.5px]">Yellow coat, silver hair in one braid</p>
          </Fact>
          <Fact label="On pages">
            <p className="px-2 py-1.5 text-[13.5px]">1, 2, 4–6</p>
          </Fact>
        </FactList>
      </>
    }
  >
    <span className={cx('relative block overflow-hidden rounded-xl', ART_PLACEHOLDER)} style={{ aspectRatio: '4 / 3' }}>
      <HeldImage source={PICTURES[0].source} alt="Mina’s sheet" fit="cover" />
    </span>
  </BoardSplit>
);

const Pane: React.FC<{ width: number; children: React.ReactNode; note: string }> = ({ width, children, note }) => (
  <figure className="m-0 min-w-0">
    <div className="max-w-full overflow-hidden rounded-xl border border-[var(--ds-hairline)] bg-[var(--ds-surface)]" style={{ width }}>
      {children}
    </div>
    <figcaption className="mt-1 text-[11.5px] text-[var(--ds-muted)]">{note}</figcaption>
  </figure>
);

const BoardPagesGallery: React.FC = () => (
  <div className="space-y-4" data-board-pages-gallery>
    <Pane width={920} note="A wide pane">
      <BoardPage label="Board pages, wide">
        <Wall />
        <Subject />
      </BoardPage>
    </Pane>
    <Pane width={340} note="The same pieces in a narrow one">
      <BoardPage label="Board pages, narrow">
        <Wall />
        <Subject />
      </BoardPage>
    </Pane>
  </div>
);

export default BoardPagesGallery;
