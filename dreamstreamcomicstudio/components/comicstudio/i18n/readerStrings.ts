// The readers' own words (owner decision 24): what every reader (the studio's Read view and full-screen reader, shared
// links, the public reader, embeds) shows around the pages: layout names, page turns, full screen, the language picker,
// the counter, the HUD, toasts, the cover intro, the cover card, the public header and its Download menu, the End card,
// Their page and Read to me. They are in the app's language (shared/appLanguage.ts), English, whatever edition is on
// screen: only the comic's own lettering changes language. A later app-language setting adds its table here, keyed by
// appLanguage(), and nothing else changes. `{n}` / `{total}` (and the other `{name}`s) are interpolated.

import { appLanguage, type AppLanguage } from '../../../shared/appLanguage';
import { languageSpec } from '../../../shared/comic/languages';

export type ReaderStringKey =
  | 'pageTurnHelp'
  | 'scrollHelp'
  | 'pageTurn'
  | 'singlePage'
  | 'facingPages'
  | 'scroll'
  | 'page'
  | 'spread'
  | 'theEnd'
  | 'toBeContinued'
  | 'previousPage'
  | 'nextPage'
  | 'fullScreen'
  | 'exitFullScreen'
  | 'original'
  | 'readsRightToLeft'
  | 'untranslatedLines'
  | 'translatedPercent'
  | 'close'
  | 'chooseLanguage'
  | 'cover'
  | 'pageOf'
  | 'download'
  | 'share'
  | 'guidedView'
  | 'settings'
  | 'startReading'
  | 'readAgain'
  // The immersive and public reader chrome (fx-readerchrome): the counter, the HUD, toasts, the cover intro, the
  // End card, the cover card and the public header. English equals the words these surfaces used before.
  | 'pagesOf'
  | 'insideCover'
  | 'chapterTitle'
  | 'transcript'
  | 'closeReader'
  | 'readerSettings'
  | 'onePageAtATime'
  | 'shareComic'
  | 'preparingDownload'
  | 'preparing'
  | 'preparingPdf'
  | 'startFromBeginning'
  | 'continueFromPage'
  | 'linkCopied'
  | 'shareFailed'
  | 'pageLinkCopied'
  | 'pageLinkFailed'
  | 'copyPageLink'
  | 'fallbackFont'
  | 'notDrawnYet'
  | 'notDrawnYetCover'
  | 'readingTitle'
  | 'openTitle'
  | 'swipeToOpen'
  | 'nothingToRead'
  | 'nothingToReadHint'
  | 'readHere'
  | 'opening'
  | 'more'
  | 'report'
  | 'madeWith'
  | 'coverOf'
  | 'loadingCover'
  | 'coverUnavailable'
  | 'byCreator'
  | 'pageCount'
  | 'onePage'
  | 'createdBy'
  | 'starring'
  | 'upNext'
  | 'readNext'
  | 'nextIssue'
  | 'browseLibrary'
  | 'makeComicsLikeThis'
  // A published Studio Original's look actions, for a signed-in reader (STY-5): the words and the names that say the book.
  | 'startComicLikeThis'
  | 'useThisLook'
  | 'startComicLike'
  | 'useLookOf'
  | 'useThisDesign'
  | 'useDesignOf'
  | 'readIn'
  | 'readInLanguage'
  // The public reader's Download menu, its notices and their dismiss button (fx-readerchrome fixes).
  | 'downloadPdf'
  | 'downloadImages'
  | 'downloadAll'
  | 'preparingImages'
  | 'preparingAll'
  | 'dismiss'
  // Handmade Books' "Their page" in the owner's readers (the HUD and toolbar toggle, the layer or sheet, each
  // handwritten page's name).
  | 'theirPage'
  | 'backToComicPage'
  | 'theirPageSheet'
  | 'theirPageLayer'
  | 'handwrittenPage'
  | 'handwrittenPageOf'
  | 'readToMe'
  | 'playReading'
  | 'pauseReading'
  | 'previousLine'
  | 'nextLine'
  | 'readingSpeed'
  | 'stopReading'
  | 'flagLine'
  | 'lineFlagged';

export type ReaderStrings = Record<ReaderStringKey, string>;

const EN: ReaderStrings = {
  pageTurnHelp: 'Drag a page edge or use the arrows to turn pages.', scrollHelp: 'Scroll vertically through the comic.',
  pageTurn: 'Page turn', singlePage: 'Single page', facingPages: 'Facing pages',
  scroll: 'Scroll',
  page: 'Page',
  spread: 'Spread',
  theEnd: 'The End.',
  toBeContinued: 'To be continued.',
  previousPage: 'Previous page',
  nextPage: 'Next page',
  fullScreen: 'Full screen',
  exitFullScreen: 'Exit full screen',
  original: 'Original',
  readsRightToLeft: 'Reads right to left',
  untranslatedLines: 'Not yet translated: {n}',
  translatedPercent: '{n}% translated',
  close: 'Close',
  chooseLanguage: 'Choose a language',
  cover: 'Cover',
  pageOf: 'Page {n} of {total}',
  download: 'Download',
  share: 'Share',
  guidedView: 'Guided View',
  settings: 'Settings',
  startReading: 'Start reading',
  readAgain: 'Read again',
  pagesOf: 'Pages {from}–{to} of {total}',
  insideCover: 'Inside cover',
  chapterTitle: 'Chapter: {title}',
  transcript: 'Page transcript',
  closeReader: 'Close reader',
  readerSettings: 'Reader settings',
  onePageAtATime: 'One page at a time',
  shareComic: 'Share this comic',
  preparingDownload: 'Preparing download…',
  preparing: 'Preparing…',
  preparingPdf: 'Preparing the PDF…',
  startFromBeginning: 'Start from the beginning',
  continueFromPage: 'Continue from page {n}',
  linkCopied: 'Link copied',
  shareFailed: 'Couldn’t share — copy the link from the address bar instead.',
  pageLinkCopied: 'Page link copied',
  pageLinkFailed: 'Couldn’t copy the page link.',
  copyPageLink: 'Copy link to page {n}',
  fallbackFont: 'Some lettering uses a fallback font on this device.',
  notDrawnYet: 'Page {n} isn’t drawn yet — showing page {shown}.',
  notDrawnYetCover: 'Page {n} isn’t drawn yet — showing the cover.',
  readingTitle: 'Reading {title}',
  openTitle: 'Open {title}',
  swipeToOpen: 'Swipe or tap to open',
  nothingToRead: 'Nothing to read yet',
  nothingToReadHint: 'Pages appear here as soon as they are drawn.',
  readHere: 'Read on this page',
  opening: 'Opening…',
  more: 'More',
  report: 'Report this comic',
  madeWith: 'Made with {name}',
  coverOf: 'Cover of {title}',
  loadingCover: 'Loading cover',
  coverUnavailable: 'Cover unavailable',
  byCreator: 'by {name}',
  pageCount: '{n} pages',
  onePage: '1 page',
  createdBy: 'Created by {name}',
  starring: 'Starring {names}',
  upNext: 'Up next',
  readNext: 'Read next',
  nextIssue: 'Next: {label}',
  browseLibrary: 'Browse the Library',
  makeComicsLikeThis: 'Make comics like this',
  startComicLikeThis: 'Start a comic like this',
  useThisLook: 'Use this look',
  startComicLike: 'Start a comic like {title}',
  useLookOf: 'Use the look of {title}',
  useThisDesign: 'Use this page design',
  useDesignOf: "Use {title}'s page design",
  readIn: 'Read in {name}',
  readInLanguage: 'Read in: {name}',
  downloadPdf: 'Download PDF', downloadImages: 'Download page images (.zip)', downloadAll: 'Download all {n} languages (.zip)',
  preparingImages: 'Preparing the page images…', preparingAll: 'Preparing every language…', dismiss: 'Dismiss',
  theirPage: 'Their page', backToComicPage: 'Back to the comic page',
  theirPageSheet: 'Their page: the handwritten page this page came from',
  theirPageLayer: 'Their page: the handwritten page this page came from. Press Escape to go back to the comic page.',
  handwrittenPage: 'The handwritten page', handwrittenPageOf: 'The handwritten page {n} of {total}',
  // Read to me (fn-readaloud)
  readToMe: 'Read to me', playReading: 'Play', pauseReading: 'Pause', previousLine: 'Previous line', nextLine: 'Next line', readingSpeed: 'Reading speed', stopReading: 'Stop reading', flagLine: 'Flag this line', lineFlagged: 'Flagged'
};

/** The readers' words per app language: one table, English, like the rest of the app. */
export const READER_STRINGS: Readonly<Record<AppLanguage, ReaderStrings>> = { en: EN };

/** The app language's table (never the edition's: a translated comic changes only its lettering). */
export const readerStrings = (): ReaderStrings => READER_STRINGS[appLanguage()];

/** One string, interpolated: readerString('pageOf', { n: 2, total: 6 }) → "Page 2 of 6". */
export const readerString = (key: ReaderStringKey, vars?: Record<string, string | number>): string => {
  const raw = readerStrings()[key];
  return vars ? raw.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : raw;
};

/** A reader surface's t(): the app language's words, interpolated. */
export type ReaderT = (key: ReaderStringKey, vars?: Record<string, string | number>) => string;

/** The readers' t(), in the app's language. */
export const appT: ReaderT = (key, vars) => readerString(key, vars);

/** A sentence as a label: its full stop dropped ("The End." → "The End"). */
export const withoutFullStop = (text: string): string => text.replace(/\.+$/, '');

/** The stored BCP-47 tag for the lang="" of a comic's own words ('te-IN' → 'te'); an unknown tag passes through. */
export const readerLangTag = (lang: string): string => languageSpec(lang)?.code ?? lang;
