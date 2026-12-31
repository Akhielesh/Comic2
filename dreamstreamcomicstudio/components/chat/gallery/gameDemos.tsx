// Made-up games for the gallery: no real title, store or price. The pictures are drawn here and no store is asked.
import React, { useMemo, useRef, useState } from 'react';
import type { GameDeal, GameDealsArtifact } from '../../../apiTypes';
import type { Dataset, DatasetKind, GamesData } from '../../../shared/board/data/types';
import { addWish } from '../../../shared/games/wishes';
import { DatasetPreviewContext, type DatasetPreview } from '../board/data/parts';
import { GameDealsCard } from '../artifacts/GameDealsCard';
import { agoIso, relDay } from './demoDates';

const checkedAt = agoIso(4);

/** A small wide picture, as stores hand them out. */
const art = (sky: [string, string], scene: string, name: string, ink = '#fff'): string =>
  `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 90" width="240" height="90"><defs><linearGradient id="s" x1="0" y1="0" x2=".3" y2="1"><stop stop-color="${sky[0]}"/><stop offset="1" stop-color="${sky[1]}"/></linearGradient></defs><rect width="240" height="90" fill="url(#s)"/>${scene}<text x="14" y="54" font-family="Georgia,serif" font-size="25" font-weight="700" letter-spacing="1.5" fill="${ink}">${name}</text></svg>`
  )}`;

const hills = '<circle cx="188" cy="34" r="17" fill="#ffe2a8"/><path d="M0 70 46 44l30 18 40-32 44 34 36-20 44 26v20H0Z" fill="#7b2f4f"/><path d="M0 82 60 62l50 16 60-20 70 20v12H0Z" fill="#3b1733"/>';
const stars = '<g fill="#fff"><circle cx="150" cy="16" r="1.4"/><circle cx="172" cy="40" r="1"/><circle cx="222" cy="12" r="1.6"/><circle cx="132" cy="70" r="1"/><circle cx="20" cy="16" r="1"/><circle cx="96" cy="12" r="1.2"/></g><circle cx="200" cy="60" r="38" fill="#2dd4cf" opacity=".9"/><ellipse cx="200" cy="60" rx="62" ry="9" fill="none" stroke="#c7fff6" stroke-width="3" transform="rotate(-18 200 60)"/>';
const forest = '<g fill="#0d3b2a"><path d="M150 90 170 24l20 66Z"/><path d="M184 90 208 10l24 80Z"/><path d="M122 90 138 46l16 44Z"/></g><circle cx="176" cy="72" r="4" fill="#ffd66b"/><circle cx="198" cy="66" r="3" fill="#ffd66b"/>';
const dungeon = '<g fill="#5b2a86"><rect x="150" y="0" width="90" height="90"/><rect x="138" y="24" width="12" height="66"/></g><g fill="#ff9d3c"><rect x="186" y="42" width="18" height="48"/><rect x="192" y="34" width="6" height="8"/></g><g fill="#26103d"><rect x="158" y="12" width="14" height="14"/><rect x="216" y="12" width="14" height="14"/></g>';
const sea = '<path d="M172 60h48l-9 15h-30Z" fill="#4a2413"/><path d="M194 14v44M198 18c17 8 17 26 0 36Z" fill="#fff4dc" stroke="#4a2413" stroke-width="2"/><path d="M0 74q15-8 30 0t30 0 30 0 30 0 30 0 30 0 30 0 30 0v16H0Z" fill="#0b4f6c"/>';
const city = '<g fill="#160b2e"><rect x="126" y="34" width="20" height="56"/><rect x="150" y="16" width="24" height="74"/><rect x="178" y="40" width="18" height="50"/><rect x="200" y="6" width="28" height="84"/></g><g fill="#ff4fa3"><rect x="155" y="24" width="4" height="6"/><rect x="164" y="40" width="4" height="6"/><rect x="207" y="18" width="5" height="7"/><rect x="217" y="36" width="5" height="7"/><rect x="183" y="50" width="4" height="6"/></g>';

const stores = (full: number, ...rows: [string, number][]): GameDeal['stores'] => rows.map(([store, price]) => ({ store, price, full, url: 'https://store.example/' }));
const game = (id: string, title: string, src: string, full: number, rows: [string, number][], more: Partial<GameDeal>): GameDeal => ({ id, title, art: src, stores: stores(full, ...rows), ...more });

const emberfall = game('1', 'Emberfall', art(['#ff9d5c', '#c2415a'], hills, 'EMBERFALL'), 39.99, [['Example Games', 11.99], ['Sample Store', 13.59], ['Demo Keys', 15.99], ['Placeholder Play', 39.99]], {
  lowest: { price: 9.99, on: relDay(-280) }, players: { percent: 94, count: 48_210, words: 'Very Positive' }, critics: { score: 88 }, released: relDay(-1_100)
});
const orbit = game('2', 'Long Orbit', art(['#0b1340', '#26166b'], stars, 'LONG ORBIT'), 24.99, [['Sample Store', 7.49], ['Example Games', 9.99]], {
  lowest: { price: 7.49, on: relDay(-3) }, players: { percent: 97, count: 12_480, words: 'Overwhelmingly Positive' }, released: relDay(-700)
});
const moss = game('3', 'Moss and Lantern', art(['#2f8f6b', '#9fd37a'], forest, 'MOSS'), 19.99, [['Example Games', 19.99], ['Demo Keys', 19.99]], {
  lowest: { price: 8.99, on: relDay(-150) }, players: { percent: 91, count: 6_130, words: 'Very Positive' }, critics: { score: 81 }, released: relDay(-420)
});
const keep = game('4', 'Sixteen Keeps', art(['#8b3fd1', '#3a1463'], dungeon, 'XVI KEEPS'), 14.99, [['Demo Keys', 4.49], ['Example Games', 5.99], ['Sample Store', 14.99]], {
  lowest: { price: 2.99, on: relDay(-510) }, players: { percent: 86, count: 22_900, words: 'Very Positive' }, released: relDay(-2_000)
});
const tide = game('5', 'Saltwind', art(['#67c7e2', '#e9f3d2'], sea, 'SALTWIND', '#0b3a4f'), 29.99, [['Placeholder Play', 17.99], ['Example Games', 20.99]], {
  lowest: { price: 14.99, on: relDay(-60) }, players: { percent: 78, count: 3_420, words: 'Mostly Positive' }, critics: { score: 74 }, released: relDay(-240)
});
const neon = game('6', 'Night Transit', art(['#ff5fa2', '#5a2bd6'], city, 'NIGHT T.'), 49.99, [['Sample Store', 34.99], ['Example Games', 37.49]], { lowest: { price: 34.99, on: relDay(0) }, released: relDay(-120) });

const sale: GameDealsArtifact = { id: 'sample-sale', asks: 'sale', games: [orbit, emberfall, moss, keep, tide, neon], state: 'read', checkedAt, example: true };
const single: GameDealsArtifact = { id: 'sample-one-game', asks: 'games', games: [emberfall], state: 'read', checkedAt, example: true };
const partial: GameDealsArtifact = {
  id: 'sample-part', asks: 'games', games: [{ ...tide, lowest: undefined }, { ...neon, art: undefined, lowest: undefined, players: undefined }], missing: ['Harbour Kings IX'], unread: ['Moss and Lantern'], state: 'part',
  why: 'The lowest prices ever and Moss and Lantern could not be looked up just now.', checkedAt, example: true
};
/** Another edition than the one asked for, and a title that is not there but has neighbours in name. */
const other: GameDealsArtifact = {
  id: 'sample-other', asks: 'games', games: [{ ...keep, title: `${keep.title} Ultimate Edition`, asked: keep.title }], missing: ['Harbour Kings'],
  near: [{ asked: 'Harbour Kings', games: [{ id: '91', title: 'Harbour Kings Racing' }, { id: '92', title: 'Harbour Kings Stories' }] }], state: 'read', checkedAt, example: true
};
const mine: GameDealsArtifact = { id: 'sample-mine', asks: 'mine', games: [], state: 'read', checkedAt, example: true };

const listed = (): GamesData => {
  let d: GamesData = { wishes: [] };
  d = addWish(d, neon, 'g1', relDay(0), 20);
  d = addWish(d, moss, 'g2', relDay(0), 9);
  d = addWish(d, keep, 'g3', relDay(0));
  return addWish(d, emberfall, 'g4', relDay(0), 12);
};

/** The card with a sample list of its own around it, so nothing the person keeps is touched. */
export const GameSample: React.FC<{ data: GameDealsArtifact; list?: boolean }> = ({ data, list }) => {
  const [rows, setRows] = useState<unknown>(() => (list ? listed() : null));
  const latest = useRef(rows);
  latest.current = rows;
  const preview = useMemo<DatasetPreview>(
    () => ({
      read: (kind: DatasetKind) => (kind === 'games' && latest.current ? ({ id: 'sample', kind, title: 'Games I want', rev: 1, updatedAt: checkedAt, data: latest.current } as Dataset) : null),
      write: (_kind, next) => { latest.current = next; setRows(next); }
    }),
    // A new object for new rows, so every reader of the context sees them.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rows]
  );
  return <DatasetPreviewContext.Provider value={preview}><GameDealsCard data={data} /></DatasetPreviewContext.Provider>;
};

export const GAME_DEMOS: { title: string; type: string; category: 'World & media'; state?: true; node: React.ReactNode }[] = [
  { title: 'Game deals (drag the price and the rating · how far each is from its lowest ever · every store)', type: 'game_deals', category: 'World & media', node: <GameSample data={sale} /> },
  { title: 'Game deals · one game, buy now or wait', type: 'game_deals', category: 'World & media', state: true, node: <GameSample data={single} list /> },
  { title: 'Game deals · my list with target prices', type: 'game_deals', category: 'World & media', state: true, node: <GameSample data={mine} list /> },
  { title: 'Game deals · part of the answer did not come', type: 'game_deals', category: 'World & media', state: true, node: <GameSample data={partial} /> },
  { title: 'Game deals · another edition, and a game with a name like it', type: 'game_deals', category: 'World & media', state: true, node: <GameSample data={other} /> },
  { title: 'Game deals · nothing on the list yet', type: 'game_deals', category: 'World & media', state: true, node: <GameSample data={mine} /> }
];
export const SAMPLE_GAMES = { sale, single, partial, other, mine };
