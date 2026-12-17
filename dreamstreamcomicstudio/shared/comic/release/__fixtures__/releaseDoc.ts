// A synthetic comic for the release tests (PUB-1): six drawn pages, two panels each, a lead (Mira) and a support (Toma),
// a place (the Lantern Market), measured panel boxes and faces, and a drawn cover. No real person, no real art.

import { createEmptyDoc, emptyRender, type ComicDoc, type Page } from '../../doc.js';

const LINES: Array<Array<[string, 'speech' | 'shout' | 'caption' | 'thought', string?]>> = [
  [['Mira wakes before the bells.', 'caption'], ['Where did the lanterns go?', 'speech', 'c_mira']],
  [['Toma, look at the market roofs!', 'shout', 'c_mira'], ['It is only the wind.', 'speech', 'c_toma']],
  [['I will find every single lantern tonight.', 'speech', 'c_mira'], ['Ok.', 'speech', 'c_toma']],
  [['The river is glowing under the bridge!', 'shout', 'c_mira'], ['Stay close to me, Mira.', 'speech', 'c_toma']],
  [['The thief was the moon all along.', 'speech', 'c_mira'], ['We have to give them back.', 'speech', 'c_toma']],
  [['Every lantern shines over the market again.', 'speech', 'c_mira'], ['The end.', 'caption']]
];

export const releaseDoc = (pages = 6): ComicDoc => {
  const doc = createEmptyDoc('p_release', 'The Lantern Thief', 1);
  doc.brief = { ...doc.brief, title: 'The Lantern Thief', logline: 'Mira chases the lights stolen from her market.' };
  doc.cast = [
    { id: 'c_mira', name: 'Mira', tier: 'lead', look: { summary: 'girl, red scarf' }, refs: [], sheet: emptyRender() } as unknown as ComicDoc['cast'][number],
    { id: 'c_toma', name: 'Toma', tier: 'support', look: { summary: 'old boatman' }, refs: [], sheet: emptyRender() } as unknown as ComicDoc['cast'][number]
  ];
  doc.places = [{ id: 'pl_market', name: 'Lantern Market', look: 'roofs and lamps', refs: [], sheet: emptyRender() }];
  doc.pages = Array.from({ length: pages }, (_v, i): Page => {
    const n = i + 1;
    const lines = LINES[i % LINES.length];
    return {
      id: `pg_${n}`,
      n,
      summary: '',
      layout: '',
      panels: lines.map(([text, kind, speakerId], j) => ({
        id: `pn_${n}_${j + 1}`,
        n: j + 1,
        size: 'medium',
        shot: 'medium',
        action: j === 0 ? `Mira at the window of the market, scene ${n}` : `Toma by the river boats, scene ${n}`,
        castIds: speakerId ? [speakerId] : [],
        lines: [{ id: `ln_${n}_${j + 1}`, kind, text, ...(speakerId ? { speakerId } : {}) }]
      })) as Page['panels'],
      balloons: [{ lineId: `ln_${n}_1`, x: 0.05, y: 0.02, w: 0.3 }],
      render: {
        status: 'ready',
        history: [],
        asset: { path: `u/user-1/p/p_release/img/page-${n}.webp`, source: 'generated', at: 1, w: 1600, h: 2400 },
        qc: {
          score: 0.9,
          issues: [],
          checkedAt: 1,
          panelBoxes: [
            { x: 0.03, y: 0.03, w: 0.94, h: 0.45 },
            { x: 0.03, y: 0.52, w: 0.94, h: 0.45 }
          ],
          keepOut: [
            { panel: 1, kind: 'face', box: { x: 0.4, y: 0.15, w: 0.12, h: 0.1 } },
            { panel: 2, kind: 'face', box: { x: 0.6, y: 0.68, w: 0.1, h: 0.08 } }
          ],
          heads: []
        }
      }
    } as unknown as Page;
  });
  doc.cover = {
    title: 'The Lantern Thief',
    render: { status: 'ready', history: [], asset: { path: 'u/user-1/p/p_release/img/cover.webp', source: 'generated', at: 1, w: 1600, h: 2400 } }
  };
  return doc;
};
