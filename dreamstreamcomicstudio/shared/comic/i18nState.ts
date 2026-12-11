// A comic's translation state (contract §9.5) on its own, apart from the translation helpers in i18n.ts.
//
// The publish text check (safety.ts) only reads a comic's editions, and safety.ts rides in every page's first load
// (services/db.ts imports it). Reading them through this module keeps the translation helpers and the language registry
// (i18n.ts, languages.ts) out of that first load: they load with the studio and the readers that use them.
// tests/config/platformChunks.test.ts checks it on the real build. i18n.ts re-exports both names, so every other
// caller keeps importing them from there.

import type { ComicDoc, I18nState } from './doc.js';

export const EMPTY_I18N: I18nState = { editions: {}, glossary: [] };

export const i18nOf = (doc: ComicDoc): I18nState => doc.i18n ?? EMPTY_I18N;
