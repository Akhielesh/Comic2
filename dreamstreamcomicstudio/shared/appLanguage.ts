// The app's own language (owner decision 24): the one source for the language every control, label, menu, sheet, card,
// message and notice is written in, in the studio and in every reader (the owner's, shared and public ones). It is
// English until the app gets its own language setting; that later work changes this module and the tables keyed by it
// (the reader's words in components/comicstudio/i18n/readerStrings.ts), nothing else.
//
// A comic's language is another thing: choosing or reading an edition changes only the comic's own lettering
// (balloons, captions, sound effects, a lettered title), which carries its own lang and dir wherever it shows.

import { dirOf, languageSpec } from './comic/languages.js';

/** The languages the app's own words are written in. */
export const APP_LANGUAGES = ['en'] as const;
export type AppLanguage = (typeof APP_LANGUAGES)[number];

/** The language the app speaks (a BCP 47 tag, also what its chrome declares in lang=""). */
export const appLanguage = (): AppLanguage => 'en';

/** The app language's direction (the chrome's dir=""). */
export const appDir = (): 'ltr' | 'rtl' => dirOf(appLanguage());

/**
 * A language named in the app's language: "Telugu", never తెలుగు. A code the registry does not know stays as it is.
 * (English names, since the app is English; a later app-language release names them in its own language here.)
 */
export const languageName = (code: string): string => languageSpec(code)?.english || code;

/**
 * A language's own name ("తెలుగు", "Español") when it differs from its app-language name: secondary text beside
 * languageName, marked with that language's lang and dir so a screen reader says it in the right voice.
 */
export const ownLanguageName = (code: string): string | undefined => {
  const spec = languageSpec(code);
  return spec && spec.endonym !== languageName(code) ? spec.endonym : undefined;
};
