// Synthetic notes for the gallery and the tests (dr-eye): invented pages, cast and words only.
import type { DirectorNote } from '../../../shared/comic/directorNotes';

export const DEMO_NOTES: DirectorNote[] = [
  {
    key: 'qc:pg_2:f1', hash: 'h1', source: 'page_check', severity: 'major', dismissed: false,
    text: "Page 2: Panel 3 · Nila's raincoat is green here; her sheet has it yellow.",
    target: { pageId: 'pg_2', page: 2, panel: 3 }, lookPage: 2, panelFix: { pageId: 'pg_2', panelId: 'pn_2_3', panel: 3 }
  },
  {
    key: 'proof:overflow:pg_4', hash: 'h2', source: 'device', severity: 'major', dismissed: false,
    text: "Page 4: the words in 1 balloon don't fit, even at the smallest size.",
    target: { pageId: 'pg_4', page: 4, panel: 2, lineIds: ['ln_7'] }, devices: ['phone', 'tablet', 'desktop'],
    fix: { kind: 'relayout', pageId: 'pg_4', label: 'Re-place the balloons' }, lookPage: 4
  },
  {
    key: 'lang:es', hash: 'h3', source: 'language', severity: 'major', dismissed: false,
    text: 'Spanish edition: 2 lines need a look before it can be published.',
    target: { lang: 'es', pageId: 'pg_3', page: 3 }, fix: { kind: 'languages', lang: 'es', lineId: 'ln_4', label: 'Review the Spanish edition' }
  },
  {
    key: 'proof:small_type:pg_1', hash: 'h4', source: 'device', severity: 'minor', dismissed: false,
    text: 'Page 1: on a phone, 2 balloons read at about 6.8 px, under the 9 px floor, even zoomed to the panel.',
    target: { pageId: 'pg_1', page: 1, panel: 1, lineIds: ['ln_1', 'ln_2'] }, devices: ['phone'],
    fix: { kind: 'relayout', pageId: 'pg_1', label: 'Re-place the balloons' }, lookPage: 1
  },
  {
    key: 'cont:pg_5:held_twice:lantern', hash: 'h5', source: 'continuity', severity: 'minor', dismissed: true,
    text: 'Page 5: the lantern is held by NILA and ODO at once.',
    target: { pageId: 'pg_5', page: 5 }, lookPage: 5
  }
];
