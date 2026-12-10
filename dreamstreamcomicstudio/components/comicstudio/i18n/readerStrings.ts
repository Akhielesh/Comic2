// Reader chrome strings in every supported language (i18n.md §11.2). Owner: P1-I18N.
//
// The ONLY app-chrome localization in scope: what a reader of a translated edition sees around the
// pages (layout names, page turns, full screen, the language picker, the end card, and — fx-readerchrome — the
// immersive reader's counter, HUD, toasts and cover intro, the cover card and the public reader's header, its Download
// menu and the notices it shows while a download is being made). A static
// table, committed for native-speaker review; anything missing falls back to English. `{n}` / `{total}` (and the
// other `{name}`s) are interpolated; numbers stay in Western digits (the comic's own page numbers).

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
  | 'previousPage'
  | 'nextPage'
  | 'fullScreen'
  | 'exitFullScreen'
  | 'language'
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
  previousPage: 'Previous page',
  nextPage: 'Next page',
  fullScreen: 'Full screen',
  exitFullScreen: 'Exit full screen',
  language: 'Language',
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
  downloadPdf: 'Download PDF', downloadImages: 'Download page images (.zip)', downloadAll: 'Download all {n} languages (.zip)',
  preparingImages: 'Preparing the page images…', preparingAll: 'Preparing every language…', dismiss: 'Dismiss',
  theirPage: 'Their page', backToComicPage: 'Back to the comic page',
  theirPageSheet: 'Their page: the handwritten page this page came from',
  theirPageLayer: 'Their page: the handwritten page this page came from. Press Escape to go back to the comic page.',
  handwrittenPage: 'The handwritten page', handwrittenPageOf: 'The handwritten page {n} of {total}',
  // Read to me (fn-readaloud)
  readToMe: 'Read to me', playReading: 'Play', pauseReading: 'Pause', previousLine: 'Previous line', nextLine: 'Next line', readingSpeed: 'Reading speed', stopReading: 'Stop reading', flagLine: 'Flag this line', lineFlagged: 'Flagged'
};

const NNBSP = ' ';

export const READER_STRINGS: Readonly<Record<string, Partial<ReaderStrings>>> = {
  en: EN,
  hi: {
    pageTurnHelp: 'पन्ने का किनारा खींचें या तीरों से पन्ना पलटें।', scrollHelp: 'कॉमिक को ऊपर-नीचे स्क्रॉल करें।',
    pageTurn: 'पन्ना पलटें', singlePage: 'एक पन्ना', facingPages: 'आमने-सामने के पन्ने',
    scroll: 'स्क्रॉल', page: 'पेज', spread: 'दो पेज', theEnd: 'समाप्त।', previousPage: 'पिछला पेज', nextPage: 'अगला पेज',
    fullScreen: 'फ़ुल स्क्रीन', exitFullScreen: 'फ़ुल स्क्रीन बंद करें', language: 'भाषा', original: 'मूल',
    readsRightToLeft: 'दाएँ से बाएँ पढ़ें', untranslatedLines: 'अभी अनूदित नहीं: {n}', translatedPercent: '{n}% अनूदित',
    close: 'बंद करें', chooseLanguage: 'भाषा चुनें', cover: 'कवर', pageOf: 'पेज {n} / {total}', download: 'डाउनलोड',
    share: 'शेयर करें', guidedView: 'गाइडेड व्यू', settings: 'सेटिंग्स', startReading: 'पढ़ना शुरू करें', readAgain: 'फिर से पढ़ें',
    pagesOf: 'पेज {from}–{to} / {total}', insideCover: 'अंदर का कवर', chapterTitle: 'अध्याय: {title}',
    transcript: 'पेज का पाठ', closeReader: 'रीडर बंद करें', readerSettings: 'रीडर सेटिंग्स',
    onePageAtATime: 'एक बार में एक पेज', shareComic: 'यह कॉमिक शेयर करें', preparingDownload: 'डाउनलोड तैयार हो रहा है…',
    preparing: 'तैयार हो रहा है…', preparingPdf: 'PDF तैयार हो रही है…', startFromBeginning: 'शुरू से पढ़ें',
    continueFromPage: 'पेज {n} से आगे पढ़ें', linkCopied: 'लिंक कॉपी हो गया', shareFailed: 'शेयर नहीं हो सका — एड्रेस बार से लिंक कॉपी करें।',
    pageLinkCopied: 'पेज का लिंक कॉपी हो गया', pageLinkFailed: 'पेज का लिंक कॉपी नहीं हो सका।', copyPageLink: 'पेज {n} का लिंक कॉपी करें',
    fallbackFont: 'इस डिवाइस पर कुछ अक्षर दूसरे फ़ॉन्ट में दिख रहे हैं।', notDrawnYet: 'पेज {n} अभी बना नहीं है — पेज {shown} दिखाया जा रहा है।', notDrawnYetCover: 'पेज {n} अभी बना नहीं है — कवर दिखाया जा रहा है।',
    readingTitle: '{title} पढ़ रहे हैं', openTitle: '{title} खोलें', swipeToOpen: 'खोलने के लिए स्वाइप या टैप करें',
    nothingToRead: 'अभी पढ़ने के लिए कुछ नहीं', nothingToReadHint: 'पेज बनते ही यहाँ दिखेंगे।', readHere: 'इसी पेज पर पढ़ें',
    opening: 'खुल रहा है…', more: 'और', report: 'इस कॉमिक की शिकायत करें',
    madeWith: '{name} से बनाया गया', coverOf: '{title} का कवर', loadingCover: 'कवर लोड हो रहा है',
    coverUnavailable: 'कवर उपलब्ध नहीं', byCreator: 'रचनाकार: {name}', pageCount: '{n} पेज',
    onePage: '1 पेज', createdBy: 'रचनाकार: {name}', starring: 'किरदार: {names}',
    upNext: 'आगे', readNext: 'अगला पढ़ें', nextIssue: 'अगला: {label}',
    browseLibrary: 'लाइब्रेरी देखें', makeComicsLikeThis: 'ऐसी कॉमिक बनाएँ', startComicLikeThis: 'ऐसी कॉमिक शुरू करें', useThisLook: 'यह लुक अपनाएँ', startComicLike: '{title} जैसी कॉमिक शुरू करें', useLookOf: '{title} का लुक अपनाएँ', useThisDesign: 'यह पेज डिज़ाइन अपनाएँ', useDesignOf: '{title} का पेज डिज़ाइन अपनाएँ', readIn: '{name} में पढ़ें',
    downloadPdf: 'PDF डाउनलोड करें', downloadImages: 'पेज की तस्वीरें डाउनलोड करें (.zip)', downloadAll: 'सभी {n} भाषाएँ डाउनलोड करें (.zip)',
    preparingImages: 'पेज की तस्वीरें तैयार हो रही हैं…', preparingAll: 'सभी भाषाएँ तैयार हो रही हैं…', dismiss: 'हटाएँ',
    theirPage: 'उनका पन्ना', backToComicPage: 'कॉमिक के पेज पर वापस जाएँ',
    theirPageSheet: 'उनका पन्ना: वह हाथ से लिखा पन्ना जिससे यह पेज बना',
    theirPageLayer: 'उनका पन्ना: वह हाथ से लिखा पन्ना जिससे यह पेज बना। कॉमिक के पेज पर लौटने के लिए Escape दबाएँ।',
    handwrittenPage: 'हाथ से लिखा पन्ना', handwrittenPageOf: 'हाथ से लिखा पन्ना {n} / {total}',
    // Read to me (fn-readaloud)
    readToMe: 'मुझे पढ़कर सुनाओ', playReading: 'चलाएँ', pauseReading: 'रोकें', previousLine: 'पिछली पंक्ति', nextLine: 'अगली पंक्ति', readingSpeed: 'पढ़ने की गति', stopReading: 'पढ़ना बंद करें', flagLine: 'इस पंक्ति पर निशान लगाएँ', lineFlagged: 'निशान लगा'
  },
  te: {
    pageTurnHelp: 'పేజీ అంచును లాగండి లేదా బాణాలతో పేజీలు తిప్పండి.', scrollHelp: 'కామిక్‌ను నిలువుగా స్క్రోల్ చేయండి.',
    pageTurn: 'పేజీ తిప్పండి', singlePage: 'ఒక పేజీ', facingPages: 'ఎదురెదురు పేజీలు',
    scroll: 'స్క్రోల్', page: 'పేజీ', spread: 'రెండు పేజీలు', theEnd: 'సమాప్తం.', previousPage: 'మునుపటి పేజీ', nextPage: 'తదుపరి పేజీ',
    fullScreen: 'పూర్తి స్క్రీన్', exitFullScreen: 'పూర్తి స్క్రీన్ నుండి బయటకు', language: 'భాష', original: 'అసలు',
    readsRightToLeft: 'కుడి నుండి ఎడమకు చదవండి', untranslatedLines: 'ఇంకా అనువదించనివి: {n}', translatedPercent: '{n}% అనువదించబడింది',
    close: 'మూసివేయి', chooseLanguage: 'భాషను ఎంచుకోండి', cover: 'ముఖచిత్రం', pageOf: 'పేజీ {n} / {total}', download: 'డౌన్‌లోడ్',
    share: 'షేర్ చేయండి', guidedView: 'గైడెడ్ వ్యూ', settings: 'సెట్టింగ్‌లు', startReading: 'చదవడం మొదలుపెట్టండి', readAgain: 'మళ్ళీ చదవండి',
    pagesOf: 'పేజీలు {from}–{to} / {total}', insideCover: 'లోపలి ముఖచిత్రం', chapterTitle: 'అధ్యాయం: {title}',
    transcript: 'పేజీ పాఠ్యం', closeReader: 'రీడర్‌ను మూసివేయి', readerSettings: 'రీడర్ సెట్టింగ్‌లు',
    onePageAtATime: 'ఒకసారి ఒక పేజీ', shareComic: 'ఈ కామిక్‌ను షేర్ చేయండి', preparingDownload: 'డౌన్‌లోడ్ సిద్ధమవుతోంది…',
    preparing: 'సిద్ధమవుతోంది…', preparingPdf: 'PDF సిద్ధమవుతోంది…', startFromBeginning: 'మొదటి నుండి చదవండి',
    continueFromPage: 'పేజీ {n} నుండి కొనసాగించండి', linkCopied: 'లింక్ కాపీ అయింది', shareFailed: 'షేర్ చేయలేకపోయాం — అడ్రస్ బార్ నుండి లింక్‌ను కాపీ చేయండి.',
    pageLinkCopied: 'పేజీ లింక్ కాపీ అయింది', pageLinkFailed: 'పేజీ లింక్‌ను కాపీ చేయలేకపోయాం.', copyPageLink: 'పేజీ {n} లింక్‌ను కాపీ చేయండి',
    fallbackFont: 'ఈ పరికరంలో కొన్ని అక్షరాలు వేరే ఫాంట్‌లో కనిపిస్తున్నాయి.', notDrawnYet: 'పేజీ {n} ఇంకా గీయలేదు — పేజీ {shown} చూపిస్తున్నాం.', notDrawnYetCover: 'పేజీ {n} ఇంకా గీయలేదు — ముఖచిత్రం చూపిస్తున్నాం.',
    readingTitle: '{title} చదువుతున్నారు', openTitle: '{title} తెరవండి', swipeToOpen: 'తెరవడానికి స్వైప్ లేదా ట్యాప్ చేయండి',
    nothingToRead: 'ఇంకా చదవడానికి ఏమీ లేదు', nothingToReadHint: 'పేజీలు గీసిన వెంటనే ఇక్కడ కనిపిస్తాయి.', readHere: 'ఈ పేజీలోనే చదవండి',
    opening: 'తెరుస్తోంది…', more: 'మరిన్ని', report: 'ఈ కామిక్‌పై ఫిర్యాదు చేయండి',
    madeWith: '{name}తో తయారైంది', coverOf: '{title} ముఖచిత్రం', loadingCover: 'ముఖచిత్రం లోడ్ అవుతోంది',
    coverUnavailable: 'ముఖచిత్రం అందుబాటులో లేదు', byCreator: 'రచన: {name}', pageCount: '{n} పేజీలు',
    onePage: '1 పేజీ', createdBy: 'రచన: {name}', starring: 'పాత్రలు: {names}',
    upNext: 'తదుపరి', readNext: 'తదుపరిది చదవండి', nextIssue: 'తదుపరి: {label}',
    browseLibrary: 'లైబ్రరీ చూడండి', makeComicsLikeThis: 'ఇలాంటి కామిక్స్ తయారు చేయండి', startComicLikeThis: 'ఇలాంటి కామిక్ మొదలుపెట్టండి', useThisLook: 'ఈ లుక్ వాడండి', startComicLike: '{title} లాంటి కామిక్ మొదలుపెట్టండి', useLookOf: '{title} లుక్ వాడండి', useThisDesign: 'ఈ పేజీ డిజైన్ వాడండి', useDesignOf: '{title} పేజీ డిజైన్ వాడండి', readIn: '{name}లో చదవండి',
    downloadPdf: 'PDF డౌన్‌లోడ్ చేయండి', downloadImages: 'పేజీ చిత్రాలను డౌన్‌లోడ్ చేయండి (.zip)', downloadAll: 'మొత్తం {n} భాషలను డౌన్‌లోడ్ చేయండి (.zip)',
    preparingImages: 'పేజీ చిత్రాలు సిద్ధమవుతున్నాయి…', preparingAll: 'అన్ని భాషలు సిద్ధమవుతున్నాయి…', dismiss: 'తీసివేయి',
    theirPage: 'వారి పేజీ', backToComicPage: 'కామిక్ పేజీకి తిరిగి వెళ్ళండి',
    theirPageSheet: 'వారి పేజీ: ఈ పేజీ వచ్చిన చేతిరాత పేజీ',
    theirPageLayer: 'వారి పేజీ: ఈ పేజీ వచ్చిన చేతిరాత పేజీ. కామిక్ పేజీకి తిరిగి వెళ్ళడానికి Escape నొక్కండి.',
    handwrittenPage: 'చేతిరాత పేజీ', handwrittenPageOf: 'చేతిరాత పేజీ {n} / {total}',
    // Read to me (fn-readaloud)
    readToMe: 'నాకు చదివి వినిపించు', playReading: 'ప్రారంభించు', pauseReading: 'విరామం', previousLine: 'మునుపటి పంక్తి', nextLine: 'తదుపరి పంక్తి', readingSpeed: 'చదివే వేగం', stopReading: 'చదవడం ఆపు', flagLine: 'ఈ పంక్తిని గుర్తించు', lineFlagged: 'గుర్తించబడింది'
  },
  ta: {
    pageTurnHelp: 'பக்க ஓரத்தை இழுக்கவும் அல்லது அம்புகளைப் பயன்படுத்தவும்.', scrollHelp: 'காமிக்ஸை மேல்கீழாக உருட்டவும்.',
    pageTurn: 'பக்கம் திருப்பவும்', singlePage: 'ஒரு பக்கம்', facingPages: 'எதிரெதிர் பக்கங்கள்',
    scroll: 'ஸ்க்ரோல்', page: 'பக்கம்', spread: 'இரு பக்கங்கள்', theEnd: 'முற்றும்.', previousPage: 'முந்தைய பக்கம்', nextPage: 'அடுத்த பக்கம்',
    fullScreen: 'முழுத் திரை', exitFullScreen: 'முழுத் திரையிலிருந்து வெளியேறு', language: 'மொழி', original: 'மூலம்',
    readsRightToLeft: 'வலமிருந்து இடமாகப் படிக்கவும்', untranslatedLines: 'இன்னும் மொழிபெயர்க்கப்படாதவை: {n}', translatedPercent: '{n}% மொழிபெயர்க்கப்பட்டது',
    close: 'மூடு', chooseLanguage: 'மொழியைத் தேர்ந்தெடுக்கவும்', cover: 'அட்டைப்படம்', pageOf: 'பக்கம் {n} / {total}', download: 'பதிவிறக்கு',
    share: 'பகிர்', guidedView: 'வழிகாட்டும் பார்வை', settings: 'அமைப்புகள்', startReading: 'படிக்கத் தொடங்கு', readAgain: 'மீண்டும் படி',
    pagesOf: 'பக்கங்கள் {from}–{to} / {total}', insideCover: 'உள் அட்டை', chapterTitle: 'அத்தியாயம்: {title}',
    transcript: 'பக்க உரை', closeReader: 'வாசிப்பானை மூடு', readerSettings: 'வாசிப்பு அமைப்புகள்',
    onePageAtATime: 'ஒரு நேரத்தில் ஒரு பக்கம்', shareComic: 'இந்தக் காமிக்ஸைப் பகிர்', preparingDownload: 'பதிவிறக்கம் தயாராகிறது…',
    preparing: 'தயாராகிறது…', preparingPdf: 'PDF தயாராகிறது…', startFromBeginning: 'தொடக்கத்திலிருந்து படி',
    continueFromPage: 'பக்கம் {n} முதல் தொடரவும்', linkCopied: 'இணைப்பு நகலெடுக்கப்பட்டது', shareFailed: 'பகிர முடியவில்லை — முகவரிப் பட்டியிலிருந்து இணைப்பை நகலெடுக்கவும்.',
    pageLinkCopied: 'பக்க இணைப்பு நகலெடுக்கப்பட்டது', pageLinkFailed: 'பக்க இணைப்பை நகலெடுக்க முடியவில்லை.', copyPageLink: 'பக்கம் {n} இணைப்பை நகலெடு',
    fallbackFont: 'இந்தச் சாதனத்தில் சில எழுத்துகள் மாற்று எழுத்துருவில் தெரிகின்றன.', notDrawnYet: 'பக்கம் {n} இன்னும் வரையப்படவில்லை — பக்கம் {shown} காட்டப்படுகிறது.', notDrawnYetCover: 'பக்கம் {n} இன்னும் வரையப்படவில்லை — அட்டைப்படம் காட்டப்படுகிறது.',
    readingTitle: '{title} படிக்கிறீர்கள்', openTitle: '{title} திற', swipeToOpen: 'திறக்க ஸ்வைப் செய்யவும் அல்லது தட்டவும்',
    nothingToRead: 'இன்னும் படிக்க எதுவும் இல்லை', nothingToReadHint: 'பக்கங்கள் வரையப்பட்டவுடன் இங்கே தோன்றும்.', readHere: 'இந்தப் பக்கத்திலேயே படி',
    opening: 'திறக்கிறது…', more: 'மேலும்', report: 'இந்தக் காமிக்ஸைப் புகாரளி',
    madeWith: '{name} மூலம் உருவாக்கப்பட்டது', coverOf: '{title} அட்டைப்படம்', loadingCover: 'அட்டைப்படம் ஏற்றப்படுகிறது',
    coverUnavailable: 'அட்டைப்படம் கிடைக்கவில்லை', byCreator: 'உருவாக்கியவர்: {name}', pageCount: '{n} பக்கங்கள்',
    onePage: '1 பக்கம்', createdBy: 'உருவாக்கியவர்: {name}', starring: 'கதாபாத்திரங்கள்: {names}',
    upNext: 'அடுத்தது', readNext: 'அடுத்ததைப் படி', nextIssue: 'அடுத்தது: {label}',
    browseLibrary: 'நூலகத்தைப் பார்', makeComicsLikeThis: 'இது போன்ற காமிக்ஸ் உருவாக்கு', startComicLikeThis: 'இது போன்ற காமிக் தொடங்கு', useThisLook: 'இந்தத் தோற்றத்தைப் பயன்படுத்து', startComicLike: '{title} போன்ற காமிக் தொடங்கு', useLookOf: '{title} தோற்றத்தைப் பயன்படுத்து', useThisDesign: 'இந்தப் பக்க வடிவமைப்பைப் பயன்படுத்து', useDesignOf: '{title} பக்க வடிவமைப்பைப் பயன்படுத்து', readIn: '{name} மொழியில் படி',
    downloadPdf: 'PDF-ஐப் பதிவிறக்கு', downloadImages: 'பக்கப் படங்களைப் பதிவிறக்கு (.zip)', downloadAll: 'அனைத்து {n} மொழிகளையும் பதிவிறக்கு (.zip)',
    preparingImages: 'பக்கப் படங்கள் தயாராகின்றன…', preparingAll: 'எல்லா மொழிகளும் தயாராகின்றன…', dismiss: 'நீக்கு',
    theirPage: 'அவர்களின் பக்கம்', backToComicPage: 'காமிக்ஸ் பக்கத்துக்குத் திரும்பு',
    theirPageSheet: 'அவர்களின் பக்கம்: இந்தப் பக்கம் உருவான கையெழுத்துப் பக்கம்',
    theirPageLayer: 'அவர்களின் பக்கம்: இந்தப் பக்கம் உருவான கையெழுத்துப் பக்கம். காமிக்ஸ் பக்கத்துக்குத் திரும்ப Escape-ஐ அழுத்தவும்.',
    handwrittenPage: 'கையெழுத்துப் பக்கம்', handwrittenPageOf: 'கையெழுத்துப் பக்கம் {n} / {total}',
    // Read to me (fn-readaloud)
    readToMe: 'எனக்குப் படித்துக் காட்டு', playReading: 'இயக்கு', pauseReading: 'இடைநிறுத்து', previousLine: 'முந்தைய வரி', nextLine: 'அடுத்த வரி', readingSpeed: 'வாசிப்பு வேகம்', stopReading: 'வாசிப்பை நிறுத்து', flagLine: 'இந்த வரியைக் குறி', lineFlagged: 'குறிக்கப்பட்டது'
  },
  kn: {
    pageTurnHelp: 'ಪುಟದ ಅಂಚನ್ನು ಎಳೆಯಿರಿ ಅಥವಾ ಬಾಣಗಳಿಂದ ಪುಟ ತಿರುಗಿಸಿ.', scrollHelp: 'ಕಾಮಿಕ್ ಅನ್ನು ಲಂಬವಾಗಿ ಸ್ಕ್ರಾಲ್ ಮಾಡಿ.',
    pageTurn: 'ಪುಟ ತಿರುಗಿಸಿ', singlePage: 'ಒಂದು ಪುಟ', facingPages: 'ಎದುರುಬದುರು ಪುಟಗಳು',
    scroll: 'ಸ್ಕ್ರೋಲ್', page: 'ಪುಟ', spread: 'ಎರಡು ಪುಟಗಳು', theEnd: 'ಮುಕ್ತಾಯ.', previousPage: 'ಹಿಂದಿನ ಪುಟ', nextPage: 'ಮುಂದಿನ ಪುಟ',
    fullScreen: 'ಪೂರ್ಣ ಪರದೆ', exitFullScreen: 'ಪೂರ್ಣ ಪರದೆಯಿಂದ ನಿರ್ಗಮಿಸಿ', language: 'ಭಾಷೆ', original: 'ಮೂಲ',
    readsRightToLeft: 'ಬಲದಿಂದ ಎಡಕ್ಕೆ ಓದಿ', untranslatedLines: 'ಇನ್ನೂ ಅನುವಾದವಾಗಿಲ್ಲ: {n}', translatedPercent: '{n}% ಅನುವಾದವಾಗಿದೆ',
    close: 'ಮುಚ್ಚಿ', chooseLanguage: 'ಭಾಷೆಯನ್ನು ಆಯ್ಕೆಮಾಡಿ', cover: 'ಮುಖಪುಟ', pageOf: 'ಪುಟ {n} / {total}', download: 'ಡೌನ್‌ಲೋಡ್',
    share: 'ಹಂಚಿಕೊಳ್ಳಿ', guidedView: 'ಮಾರ್ಗದರ್ಶಿ ವೀಕ್ಷಣೆ', settings: 'ಸೆಟ್ಟಿಂಗ್‌ಗಳು', startReading: 'ಓದಲು ಪ್ರಾರಂಭಿಸಿ', readAgain: 'ಮತ್ತೆ ಓದಿ',
    pagesOf: 'ಪುಟಗಳು {from}–{to} / {total}', insideCover: 'ಒಳ ಮುಖಪುಟ', chapterTitle: 'ಅಧ್ಯಾಯ: {title}',
    transcript: 'ಪುಟದ ಪಠ್ಯ', closeReader: 'ರೀಡರ್ ಮುಚ್ಚಿ', readerSettings: 'ರೀಡರ್ ಸೆಟ್ಟಿಂಗ್‌ಗಳು',
    onePageAtATime: 'ಒಮ್ಮೆಗೆ ಒಂದು ಪುಟ', shareComic: 'ಈ ಕಾಮಿಕ್ ಹಂಚಿಕೊಳ್ಳಿ', preparingDownload: 'ಡೌನ್‌ಲೋಡ್ ಸಿದ್ಧವಾಗುತ್ತಿದೆ…',
    preparing: 'ಸಿದ್ಧವಾಗುತ್ತಿದೆ…', preparingPdf: 'PDF ಸಿದ್ಧವಾಗುತ್ತಿದೆ…', startFromBeginning: 'ಆರಂಭದಿಂದ ಓದಿ',
    continueFromPage: 'ಪುಟ {n} ರಿಂದ ಮುಂದುವರಿಸಿ', linkCopied: 'ಲಿಂಕ್ ನಕಲಿಸಲಾಗಿದೆ', shareFailed: 'ಹಂಚಿಕೊಳ್ಳಲಾಗಲಿಲ್ಲ — ವಿಳಾಸ ಪಟ್ಟಿಯಿಂದ ಲಿಂಕ್ ನಕಲಿಸಿ.',
    pageLinkCopied: 'ಪುಟದ ಲಿಂಕ್ ನಕಲಿಸಲಾಗಿದೆ', pageLinkFailed: 'ಪುಟದ ಲಿಂಕ್ ನಕಲಿಸಲಾಗಲಿಲ್ಲ.', copyPageLink: 'ಪುಟ {n} ಲಿಂಕ್ ನಕಲಿಸಿ',
    fallbackFont: 'ಈ ಸಾಧನದಲ್ಲಿ ಕೆಲವು ಅಕ್ಷರಗಳು ಬದಲಿ ಫಾಂಟ್‌ನಲ್ಲಿ ಕಾಣುತ್ತಿವೆ.', notDrawnYet: 'ಪುಟ {n} ಇನ್ನೂ ಚಿತ್ರಿಸಿಲ್ಲ — ಪುಟ {shown} ತೋರಿಸಲಾಗುತ್ತಿದೆ.', notDrawnYetCover: 'ಪುಟ {n} ಇನ್ನೂ ಚಿತ್ರಿಸಿಲ್ಲ — ಮುಖಪುಟ ತೋರಿಸಲಾಗುತ್ತಿದೆ.',
    readingTitle: '{title} ಓದುತ್ತಿದ್ದೀರಿ', openTitle: '{title} ತೆರೆಯಿರಿ', swipeToOpen: 'ತೆರೆಯಲು ಸ್ವೈಪ್ ಅಥವಾ ಟ್ಯಾಪ್ ಮಾಡಿ',
    nothingToRead: 'ಇನ್ನೂ ಓದಲು ಏನೂ ಇಲ್ಲ', nothingToReadHint: 'ಪುಟಗಳನ್ನು ಚಿತ್ರಿಸಿದ ಕೂಡಲೇ ಇಲ್ಲಿ ಕಾಣಿಸುತ್ತವೆ.', readHere: 'ಈ ಪುಟದಲ್ಲೇ ಓದಿ',
    opening: 'ತೆರೆಯುತ್ತಿದೆ…', more: 'ಇನ್ನಷ್ಟು', report: 'ಈ ಕಾಮಿಕ್ ಬಗ್ಗೆ ವರದಿ ಮಾಡಿ',
    madeWith: '{name} ಬಳಸಿ ತಯಾರಿಸಲಾಗಿದೆ', coverOf: '{title} ಮುಖಪುಟ', loadingCover: 'ಮುಖಪುಟ ಲೋಡ್ ಆಗುತ್ತಿದೆ',
    coverUnavailable: 'ಮುಖಪುಟ ಲಭ್ಯವಿಲ್ಲ', byCreator: 'ರಚನೆ: {name}', pageCount: '{n} ಪುಟಗಳು',
    onePage: '1 ಪುಟ', createdBy: 'ರಚನೆ: {name}', starring: 'ಪಾತ್ರಗಳು: {names}',
    upNext: 'ಮುಂದಿನದು', readNext: 'ಮುಂದಿನದನ್ನು ಓದಿ', nextIssue: 'ಮುಂದಿನದು: {label}',
    browseLibrary: 'ಲೈಬ್ರರಿ ನೋಡಿ', makeComicsLikeThis: 'ಇಂತಹ ಕಾಮಿಕ್ಸ್ ಮಾಡಿ', startComicLikeThis: 'ಇಂತಹ ಕಾಮಿಕ್ ಆರಂಭಿಸಿ', useThisLook: 'ಈ ಲುಕ್ ಬಳಸಿ', startComicLike: '{title} ತರಹದ ಕಾಮಿಕ್ ಆರಂಭಿಸಿ', useLookOf: '{title} ಲುಕ್ ಬಳಸಿ', useThisDesign: 'ಈ ಪುಟ ವಿನ್ಯಾಸ ಬಳಸಿ', useDesignOf: '{title} ಪುಟ ವಿನ್ಯಾಸ ಬಳಸಿ', readIn: '{name} ನಲ್ಲಿ ಓದಿ',
    downloadPdf: 'PDF ಡೌನ್‌ಲೋಡ್ ಮಾಡಿ', downloadImages: 'ಪುಟದ ಚಿತ್ರಗಳನ್ನು ಡೌನ್‌ಲೋಡ್ ಮಾಡಿ (.zip)', downloadAll: 'ಎಲ್ಲಾ {n} ಭಾಷೆಗಳನ್ನು ಡೌನ್‌ಲೋಡ್ ಮಾಡಿ (.zip)',
    preparingImages: 'ಪುಟದ ಚಿತ್ರಗಳು ಸಿದ್ಧವಾಗುತ್ತಿವೆ…', preparingAll: 'ಎಲ್ಲಾ ಭಾಷೆಗಳು ಸಿದ್ಧವಾಗುತ್ತಿವೆ…', dismiss: 'ತೆಗೆದುಹಾಕಿ',
    theirPage: 'ಅವರ ಪುಟ', backToComicPage: 'ಕಾಮಿಕ್ ಪುಟಕ್ಕೆ ಹಿಂತಿರುಗಿ',
    theirPageSheet: 'ಅವರ ಪುಟ: ಈ ಪುಟ ಬಂದ ಕೈಬರಹದ ಪುಟ',
    theirPageLayer: 'ಅವರ ಪುಟ: ಈ ಪುಟ ಬಂದ ಕೈಬರಹದ ಪುಟ. ಕಾಮಿಕ್ ಪುಟಕ್ಕೆ ಹಿಂತಿರುಗಲು Escape ಒತ್ತಿ.',
    handwrittenPage: 'ಕೈಬರಹದ ಪುಟ', handwrittenPageOf: 'ಕೈಬರಹದ ಪುಟ {n} / {total}',
    // Read to me (fn-readaloud)
    readToMe: 'ನನಗೆ ಓದಿ ಹೇಳು', playReading: 'ಪ್ರಾರಂಭಿಸು', pauseReading: 'ವಿರಾಮ', previousLine: 'ಹಿಂದಿನ ಸಾಲು', nextLine: 'ಮುಂದಿನ ಸಾಲು', readingSpeed: 'ಓದುವ ವೇಗ', stopReading: 'ಓದುವುದನ್ನು ನಿಲ್ಲಿಸು', flagLine: 'ಈ ಸಾಲನ್ನು ಗುರುತಿಸು', lineFlagged: 'ಗುರುತಿಸಲಾಗಿದೆ'
  },
  ml: {
    pageTurnHelp: 'താളിന്റെ അരിക് വലിക്കുകയോ അമ്പുകൾ ഉപയോഗിക്കുകയോ ചെയ്യുക.', scrollHelp: 'കോമിക് വായിക്കാൻ മുകളിലേക്കും താഴേക്കും സ്ക്രോൾ ചെയ്യുക.',
    pageTurn: 'താൾ മറിക്കുക', singlePage: 'ഒറ്റ താൾ', facingPages: 'എതിർ താളുകൾ',
    scroll: 'സ്ക്രോൾ', page: 'പേജ്', spread: 'രണ്ട് പേജ്', theEnd: 'ശുഭം.', previousPage: 'മുമ്പത്തെ പേജ്', nextPage: 'അടുത്ത പേജ്',
    fullScreen: 'പൂർണ്ണ സ്ക്രീൻ', exitFullScreen: 'പൂർണ്ണ സ്ക്രീനിൽ നിന്ന് പുറത്തുകടക്കുക', language: 'ഭാഷ', original: 'മൂലം',
    readsRightToLeft: 'വലത്തുനിന്ന് ഇടത്തോട്ട് വായിക്കുക', untranslatedLines: 'ഇനിയും വിവർത്തനം ചെയ്യാത്തവ: {n}', translatedPercent: '{n}% വിവർത്തനം ചെയ്തു',
    close: 'അടയ്ക്കുക', chooseLanguage: 'ഭാഷ തിരഞ്ഞെടുക്കുക', cover: 'കവർ', pageOf: 'പേജ് {n} / {total}', download: 'ഡൗൺലോഡ്',
    share: 'പങ്കിടുക', guidedView: 'ഗൈഡഡ് വ്യൂ', settings: 'ക്രമീകരണങ്ങൾ', startReading: 'വായന തുടങ്ങുക', readAgain: 'വീണ്ടും വായിക്കുക',
    pagesOf: 'പേജ് {from}–{to} / {total}', insideCover: 'അകത്തെ കവർ', chapterTitle: 'അധ്യായം: {title}',
    transcript: 'പേജിലെ വാചകം', closeReader: 'റീഡർ അടയ്ക്കുക', readerSettings: 'റീഡർ ക്രമീകരണങ്ങൾ',
    onePageAtATime: 'ഒരു സമയം ഒരു പേജ്', shareComic: 'ഈ കോമിക് പങ്കിടുക', preparingDownload: 'ഡൗൺലോഡ് തയ്യാറാകുന്നു…',
    preparing: 'തയ്യാറാകുന്നു…', preparingPdf: 'PDF തയ്യാറാകുന്നു…', startFromBeginning: 'തുടക്കം മുതൽ വായിക്കുക',
    continueFromPage: 'പേജ് {n} മുതൽ തുടരുക', linkCopied: 'ലിങ്ക് പകർത്തി', shareFailed: 'പങ്കിടാനായില്ല — വിലാസ ബാറിൽ നിന്ന് ലിങ്ക് പകർത്തുക.',
    pageLinkCopied: 'പേജിന്റെ ലിങ്ക് പകർത്തി', pageLinkFailed: 'പേജിന്റെ ലിങ്ക് പകർത്താനായില്ല.', copyPageLink: 'പേജ് {n} ലിങ്ക് പകർത്തുക',
    fallbackFont: 'ഈ ഉപകരണത്തിൽ ചില അക്ഷരങ്ങൾ മറ്റൊരു ഫോണ്ടിലാണ് കാണിക്കുന്നത്.', notDrawnYet: 'പേജ് {n} ഇനിയും വരച്ചിട്ടില്ല — പേജ് {shown} കാണിക്കുന്നു.', notDrawnYetCover: 'പേജ് {n} ഇനിയും വരച്ചിട്ടില്ല — കവർ കാണിക്കുന്നു.',
    readingTitle: '{title} വായിക്കുന്നു', openTitle: '{title} തുറക്കുക', swipeToOpen: 'തുറക്കാൻ സ്വൈപ്പ് ചെയ്യുക അല്ലെങ്കിൽ ടാപ്പ് ചെയ്യുക',
    nothingToRead: 'ഇതുവരെ വായിക്കാൻ ഒന്നുമില്ല', nothingToReadHint: 'പേജുകൾ വരച്ചാലുടൻ ഇവിടെ കാണാം.', readHere: 'ഈ പേജിൽത്തന്നെ വായിക്കുക',
    opening: 'തുറക്കുന്നു…', more: 'കൂടുതൽ', report: 'ഈ കോമിക് റിപ്പോർട്ട് ചെയ്യുക',
    madeWith: '{name} ഉപയോഗിച്ച് നിർമ്മിച്ചത്', coverOf: '{title} കവർ', loadingCover: 'കവർ ലോഡ് ചെയ്യുന്നു',
    coverUnavailable: 'കവർ ലഭ്യമല്ല', byCreator: 'സൃഷ്ടി: {name}', pageCount: '{n} പേജുകൾ',
    onePage: '1 പേജ്', createdBy: 'സൃഷ്ടി: {name}', starring: 'കഥാപാത്രങ്ങൾ: {names}',
    upNext: 'അടുത്തത്', readNext: 'അടുത്തത് വായിക്കുക', nextIssue: 'അടുത്തത്: {label}',
    browseLibrary: 'ലൈബ്രറി കാണുക', makeComicsLikeThis: 'ഇതുപോലുള്ള കോമിക്കുകൾ നിർമ്മിക്കുക', startComicLikeThis: 'ഇതുപോലൊരു കോമിക് തുടങ്ങുക', useThisLook: 'ഈ ലുക്ക് ഉപയോഗിക്കുക', startComicLike: '{title} പോലൊരു കോമിക് തുടങ്ങുക', useLookOf: '{title} ലുക്ക് ഉപയോഗിക്കുക', useThisDesign: 'ഈ പേജ് ഡിസൈൻ ഉപയോഗിക്കുക', useDesignOf: '{title} പേജ് ഡിസൈൻ ഉപയോഗിക്കുക', readIn: '{name} ഭാഷയിൽ വായിക്കുക',
    downloadPdf: 'PDF ഡൗൺലോഡ് ചെയ്യുക', downloadImages: 'പേജ് ചിത്രങ്ങൾ ഡൗൺലോഡ് ചെയ്യുക (.zip)', downloadAll: 'എല്ലാ {n} ഭാഷകളും ഡൗൺലോഡ് ചെയ്യുക (.zip)',
    preparingImages: 'പേജ് ചിത്രങ്ങൾ തയ്യാറാകുന്നു…', preparingAll: 'എല്ലാ ഭാഷകളും തയ്യാറാകുന്നു…', dismiss: 'നീക്കുക',
    theirPage: 'അവരുടെ പേജ്', backToComicPage: 'കോമിക് പേജിലേക്ക് മടങ്ങുക',
    theirPageSheet: 'അവരുടെ പേജ്: ഈ പേജ് ഉണ്ടായ കൈയെഴുത്ത് പേജ്',
    theirPageLayer: 'അവരുടെ പേജ്: ഈ പേജ് ഉണ്ടായ കൈയെഴുത്ത് പേജ്. കോമിക് പേജിലേക്ക് മടങ്ങാൻ Escape അമർത്തുക.',
    handwrittenPage: 'കൈയെഴുത്ത് പേജ്', handwrittenPageOf: 'കൈയെഴുത്ത് പേജ് {n} / {total}',
    // Read to me (fn-readaloud)
    readToMe: 'എനിക്ക് വായിച്ചു തരൂ', playReading: 'പ്ലേ ചെയ്യുക', pauseReading: 'താൽക്കാലികമായി നിർത്തുക', previousLine: 'മുമ്പത്തെ വരി', nextLine: 'അടുത്ത വരി', readingSpeed: 'വായനാ വേഗം', stopReading: 'വായന നിർത്തുക', flagLine: 'ഈ വരി അടയാളപ്പെടുത്തുക', lineFlagged: 'അടയാളപ്പെടുത്തി'
  },
  mr: {
    pageTurnHelp: 'पानाची कड ओढा किंवा बाणांनी पान उलटा.', scrollHelp: 'कॉमिक वर-खाली स्क्रोल करा.',
    pageTurn: 'पान उलटा', singlePage: 'एक पान', facingPages: 'समोरासमोरची पाने',
    scroll: 'स्क्रोल', page: 'पान', spread: 'दोन पाने', theEnd: 'समाप्त.', previousPage: 'मागील पान', nextPage: 'पुढील पान',
    fullScreen: 'पूर्ण स्क्रीन', exitFullScreen: 'पूर्ण स्क्रीनमधून बाहेर पडा', language: 'भाषा', original: 'मूळ',
    readsRightToLeft: 'उजवीकडून डावीकडे वाचा', untranslatedLines: 'अजून अनुवाद न झालेल्या: {n}', translatedPercent: '{n}% अनुवादित',
    close: 'बंद करा', chooseLanguage: 'भाषा निवडा', cover: 'मुखपृष्ठ', pageOf: 'पान {n} / {total}', download: 'डाउनलोड',
    share: 'शेअर करा', guidedView: 'मार्गदर्शित दृश्य', settings: 'सेटिंग्ज', startReading: 'वाचायला सुरुवात करा', readAgain: 'पुन्हा वाचा',
    pagesOf: 'पाने {from}–{to} / {total}', insideCover: 'आतील मुखपृष्ठ', chapterTitle: 'प्रकरण: {title}',
    transcript: 'पानाचा मजकूर', closeReader: 'रीडर बंद करा', readerSettings: 'रीडर सेटिंग्ज',
    onePageAtATime: 'एका वेळी एक पान', shareComic: 'हे कॉमिक शेअर करा', preparingDownload: 'डाउनलोड तयार होत आहे…',
    preparing: 'तयार होत आहे…', preparingPdf: 'PDF तयार होत आहे…', startFromBeginning: 'सुरुवातीपासून वाचा',
    continueFromPage: 'पान {n} पासून पुढे वाचा', linkCopied: 'लिंक कॉपी झाली', shareFailed: 'शेअर करता आले नाही — ॲड्रेस बारमधून लिंक कॉपी करा.',
    pageLinkCopied: 'पानाची लिंक कॉपी झाली', pageLinkFailed: 'पानाची लिंक कॉपी करता आली नाही.', copyPageLink: 'पान {n} ची लिंक कॉपी करा',
    fallbackFont: 'या डिव्हाइसवर काही अक्षरे दुसऱ्या फॉन्टमध्ये दिसत आहेत.', notDrawnYet: 'पान {n} अजून काढलेले नाही — पान {shown} दाखवत आहोत.', notDrawnYetCover: 'पान {n} अजून काढलेले नाही — मुखपृष्ठ दाखवत आहोत.',
    readingTitle: '{title} वाचत आहात', openTitle: '{title} उघडा', swipeToOpen: 'उघडण्यासाठी स्वाइप किंवा टॅप करा',
    nothingToRead: 'अजून वाचण्यासारखे काही नाही', nothingToReadHint: 'पाने काढली की लगेच इथे दिसतील.', readHere: 'याच पानावर वाचा',
    opening: 'उघडत आहे…', more: 'आणखी', report: 'या कॉमिकची तक्रार करा',
    madeWith: '{name} वापरून बनवले', coverOf: '{title} चे मुखपृष्ठ', loadingCover: 'मुखपृष्ठ लोड होत आहे',
    coverUnavailable: 'मुखपृष्ठ उपलब्ध नाही', byCreator: 'निर्मिती: {name}', pageCount: '{n} पाने',
    onePage: '1 पान', createdBy: 'निर्मिती: {name}', starring: 'पात्रे: {names}',
    upNext: 'पुढे', readNext: 'पुढचे वाचा', nextIssue: 'पुढे: {label}',
    browseLibrary: 'लायब्ररी पाहा', makeComicsLikeThis: 'असे कॉमिक बनवा', startComicLikeThis: 'असे कॉमिक सुरू करा', useThisLook: 'हा लुक वापरा', startComicLike: '{title} सारखे कॉमिक सुरू करा', useLookOf: '{title} चा लुक वापरा', useThisDesign: 'हे पान डिझाइन वापरा', useDesignOf: '{title} चे पान डिझाइन वापरा', readIn: '{name} मध्ये वाचा',
    downloadPdf: 'PDF डाउनलोड करा', downloadImages: 'पानांची चित्रे डाउनलोड करा (.zip)', downloadAll: 'सर्व {n} भाषा डाउनलोड करा (.zip)',
    preparingImages: 'पानांची चित्रे तयार होत आहेत…', preparingAll: 'सर्व भाषा तयार होत आहेत…', dismiss: 'काढा',
    theirPage: 'त्यांचे पान', backToComicPage: 'कॉमिकच्या पानावर परत जा',
    theirPageSheet: 'त्यांचे पान: ज्या हस्तलिखित पानावरून हे पान आले ते',
    theirPageLayer: 'त्यांचे पान: ज्या हस्तलिखित पानावरून हे पान आले ते. कॉमिकच्या पानावर परत जाण्यासाठी Escape दाबा.',
    handwrittenPage: 'हस्तलिखित पान', handwrittenPageOf: 'हस्तलिखित पान {n} / {total}',
    // Read to me (fn-readaloud)
    readToMe: 'मला वाचून दाखव', playReading: 'सुरू करा', pauseReading: 'थांबवा', previousLine: 'मागील ओळ', nextLine: 'पुढील ओळ', readingSpeed: 'वाचनाचा वेग', stopReading: 'वाचन बंद करा', flagLine: 'ही ओळ चिन्हांकित करा', lineFlagged: 'चिन्हांकित'
  },
  bn: {
    pageTurnHelp: 'পাতার কিনারা টানুন বা তির দিয়ে পাতা উল্টান।', scrollHelp: 'কমিকটি ওপর-নিচে স্ক্রল করুন।',
    pageTurn: 'পাতা উল্টান', singlePage: 'একটি পাতা', facingPages: 'পাশাপাশি পাতা',
    scroll: 'স্ক্রল', page: 'পাতা', spread: 'দুই পাতা', theEnd: 'সমাপ্ত।', previousPage: 'আগের পাতা', nextPage: 'পরের পাতা',
    fullScreen: 'পূর্ণ স্ক্রিন', exitFullScreen: 'পূর্ণ স্ক্রিন থেকে বেরোন', language: 'ভাষা', original: 'মূল',
    readsRightToLeft: 'ডান থেকে বাঁয়ে পড়ুন', untranslatedLines: 'এখনও অনূদিত হয়নি: {n}', translatedPercent: '{n}% অনূদিত',
    close: 'বন্ধ করুন', chooseLanguage: 'ভাষা বেছে নিন', cover: 'প্রচ্ছদ', pageOf: 'পাতা {n} / {total}', download: 'ডাউনলোড',
    share: 'শেয়ার করুন', guidedView: 'গাইডেড ভিউ', settings: 'সেটিংস', startReading: 'পড়া শুরু করুন', readAgain: 'আবার পড়ুন',
    pagesOf: 'পাতা {from}–{to} / {total}', insideCover: 'ভেতরের প্রচ্ছদ', chapterTitle: 'অধ্যায়: {title}',
    transcript: 'পাতার লেখা', closeReader: 'রিডার বন্ধ করুন', readerSettings: 'রিডার সেটিংস',
    onePageAtATime: 'একবারে একটি পাতা', shareComic: 'এই কমিকটি শেয়ার করুন', preparingDownload: 'ডাউনলোড তৈরি হচ্ছে…',
    preparing: 'তৈরি হচ্ছে…', preparingPdf: 'PDF তৈরি হচ্ছে…', startFromBeginning: 'শুরু থেকে পড়ুন',
    continueFromPage: 'পাতা {n} থেকে পড়া চালিয়ে যান', linkCopied: 'লিংক কপি হয়েছে', shareFailed: 'শেয়ার করা গেল না — অ্যাড্রেস বার থেকে লিংকটি কপি করুন।',
    pageLinkCopied: 'পাতার লিংক কপি হয়েছে', pageLinkFailed: 'পাতার লিংক কপি করা গেল না।', copyPageLink: 'পাতা {n}-এর লিংক কপি করুন',
    fallbackFont: 'এই ডিভাইসে কিছু লেখা বিকল্প ফন্টে দেখাচ্ছে।', notDrawnYet: 'পাতা {n} এখনও আঁকা হয়নি — পাতা {shown} দেখানো হচ্ছে।', notDrawnYetCover: 'পাতা {n} এখনও আঁকা হয়নি — প্রচ্ছদ দেখানো হচ্ছে।',
    readingTitle: '{title} পড়ছেন', openTitle: '{title} খুলুন', swipeToOpen: 'খুলতে সোয়াইপ বা ট্যাপ করুন',
    nothingToRead: 'এখনও পড়ার মতো কিছু নেই', nothingToReadHint: 'পাতা আঁকা হলেই এখানে দেখা যাবে।', readHere: 'এই পাতাতেই পড়ুন',
    opening: 'খুলছে…', more: 'আরও', report: 'এই কমিকটি রিপোর্ট করুন',
    madeWith: '{name} দিয়ে তৈরি', coverOf: '{title}-এর প্রচ্ছদ', loadingCover: 'প্রচ্ছদ লোড হচ্ছে',
    coverUnavailable: 'প্রচ্ছদ পাওয়া যাচ্ছে না', byCreator: 'নির্মাতা: {name}', pageCount: '{n} পাতা',
    onePage: '1টি পাতা', createdBy: 'নির্মাতা: {name}', starring: 'চরিত্র: {names}',
    upNext: 'এরপর', readNext: 'পরেরটি পড়ুন', nextIssue: 'পরের: {label}',
    browseLibrary: 'লাইব্রেরি দেখুন', makeComicsLikeThis: 'এমন কমিক বানান', startComicLikeThis: 'এমন একটি কমিক শুরু করুন', useThisLook: 'এই লুক ব্যবহার করুন', startComicLike: '{title}-এর মতো কমিক শুরু করুন', useLookOf: '{title}-এর লুক ব্যবহার করুন', useThisDesign: 'এই পাতার নকশা ব্যবহার করুন', useDesignOf: '{title}-এর পাতার নকশা ব্যবহার করুন', readIn: '{name}-এ পড়ুন',
    downloadPdf: 'PDF ডাউনলোড করুন', downloadImages: 'পাতার ছবি ডাউনলোড করুন (.zip)', downloadAll: 'সব {n}টি ভাষা ডাউনলোড করুন (.zip)',
    preparingImages: 'পাতার ছবি তৈরি হচ্ছে…', preparingAll: 'সব ভাষা তৈরি হচ্ছে…', dismiss: 'সরান',
    theirPage: 'ওদের পাতা', backToComicPage: 'কমিকের পাতায় ফিরে যান',
    theirPageSheet: 'ওদের পাতা: যে হাতে লেখা পাতা থেকে এই পাতাটি এসেছে',
    theirPageLayer: 'ওদের পাতা: যে হাতে লেখা পাতা থেকে এই পাতাটি এসেছে। কমিকের পাতায় ফিরতে Escape চাপুন।',
    handwrittenPage: 'হাতে লেখা পাতা', handwrittenPageOf: 'হাতে লেখা পাতা {n} / {total}',
    // Read to me (fn-readaloud)
    readToMe: 'আমাকে পড়ে শোনাও', playReading: 'চালাও', pauseReading: 'থামাও', previousLine: 'আগের লাইন', nextLine: 'পরের লাইন', readingSpeed: 'পড়ার গতি', stopReading: 'পড়া বন্ধ করো', flagLine: 'এই লাইনে চিহ্ন দাও', lineFlagged: 'চিহ্নিত'
  },
  gu: {
    pageTurnHelp: 'પાનાની ધાર ખેંચો અથવા તીરથી પાનાં ફેરવો.', scrollHelp: 'કોમિક ઉપર-નીચે સ્ક્રોલ કરો.',
    pageTurn: 'પાનું ફેરવો', singlePage: 'એક પાનું', facingPages: 'સામસામેનાં પાનાં',
    scroll: 'સ્ક્રોલ', page: 'પાનું', spread: 'બે પાનાં', theEnd: 'સમાપ્ત.', previousPage: 'પાછલું પાનું', nextPage: 'આગલું પાનું',
    fullScreen: 'પૂર્ણ સ્ક્રીન', exitFullScreen: 'પૂર્ણ સ્ક્રીનમાંથી બહાર નીકળો', language: 'ભાષા', original: 'મૂળ',
    readsRightToLeft: 'જમણેથી ડાબે વાંચો', untranslatedLines: 'હજી અનુવાદ બાકી: {n}', translatedPercent: '{n}% અનુવાદિત',
    close: 'બંધ કરો', chooseLanguage: 'ભાષા પસંદ કરો', cover: 'મુખપૃષ્ઠ', pageOf: 'પાનું {n} / {total}', download: 'ડાઉનલોડ',
    share: 'શેર કરો', guidedView: 'માર્ગદર્શિત દૃશ્ય', settings: 'સેટિંગ્સ', startReading: 'વાંચવાનું શરૂ કરો', readAgain: 'ફરી વાંચો',
    pagesOf: 'પાનાં {from}–{to} / {total}', insideCover: 'અંદરનું મુખપૃષ્ઠ', chapterTitle: 'પ્રકરણ: {title}',
    transcript: 'પાનાનું લખાણ', closeReader: 'રીડર બંધ કરો', readerSettings: 'રીડર સેટિંગ્સ',
    onePageAtATime: 'એક સમયે એક પાનું', shareComic: 'આ કોમિક શેર કરો', preparingDownload: 'ડાઉનલોડ તૈયાર થઈ રહ્યું છે…',
    preparing: 'તૈયાર થઈ રહ્યું છે…', preparingPdf: 'PDF તૈયાર થઈ રહી છે…', startFromBeginning: 'શરૂઆતથી વાંચો',
    continueFromPage: 'પાનું {n} થી આગળ વાંચો', linkCopied: 'લિંક કૉપિ થઈ', shareFailed: 'શેર ન થઈ શક્યું — ઍડ્રેસ બારમાંથી લિંક કૉપિ કરો.',
    pageLinkCopied: 'પાનાની લિંક કૉપિ થઈ', pageLinkFailed: 'પાનાની લિંક કૉપિ ન થઈ શકી.', copyPageLink: 'પાનું {n} ની લિંક કૉપિ કરો',
    fallbackFont: 'આ ઉપકરણ પર કેટલાક અક્ષરો વૈકલ્પિક ફૉન્ટમાં દેખાય છે.', notDrawnYet: 'પાનું {n} હજી દોરાયું નથી — પાનું {shown} બતાવીએ છીએ.', notDrawnYetCover: 'પાનું {n} હજી દોરાયું નથી — મુખપૃષ્ઠ બતાવીએ છીએ.',
    readingTitle: '{title} વાંચી રહ્યા છો', openTitle: '{title} ખોલો', swipeToOpen: 'ખોલવા માટે સ્વાઇપ અથવા ટૅપ કરો',
    nothingToRead: 'હજી વાંચવા માટે કંઈ નથી', nothingToReadHint: 'પાનાં દોરાતાં જ અહીં દેખાશે.', readHere: 'આ જ પાના પર વાંચો',
    opening: 'ખૂલી રહ્યું છે…', more: 'વધુ', report: 'આ કોમિકની ફરિયાદ કરો',
    madeWith: '{name} વડે બનાવેલું', coverOf: '{title}નું મુખપૃષ્ઠ', loadingCover: 'મુખપૃષ્ઠ લોડ થઈ રહ્યું છે',
    coverUnavailable: 'મુખપૃષ્ઠ ઉપલબ્ધ નથી', byCreator: 'સર્જક: {name}', pageCount: '{n} પાનાં',
    onePage: '1 પાનું', createdBy: 'સર્જક: {name}', starring: 'પાત્રો: {names}',
    upNext: 'હવે પછી', readNext: 'આગળનું વાંચો', nextIssue: 'આગળ: {label}',
    browseLibrary: 'લાઇબ્રેરી જુઓ', makeComicsLikeThis: 'આવાં કોમિક બનાવો', startComicLikeThis: 'આવું કોમિક શરૂ કરો', useThisLook: 'આ લુક વાપરો', startComicLike: '{title} જેવું કોમિક શરૂ કરો', useLookOf: '{title} નો લુક વાપરો', useThisDesign: 'આ પાનાની ડિઝાઇન વાપરો', useDesignOf: '{title} ની પાનાની ડિઝાઇન વાપરો', readIn: '{name}માં વાંચો',
    downloadPdf: 'PDF ડાઉનલોડ કરો', downloadImages: 'પાનાંની છબીઓ ડાઉનલોડ કરો (.zip)', downloadAll: 'બધી {n} ભાષાઓ ડાઉનલોડ કરો (.zip)',
    preparingImages: 'પાનાંની છબીઓ તૈયાર થઈ રહી છે…', preparingAll: 'બધી ભાષાઓ તૈયાર થઈ રહી છે…', dismiss: 'દૂર કરો',
    theirPage: 'તેમનું પાનું', backToComicPage: 'કોમિકના પાના પર પાછા જાઓ',
    theirPageSheet: 'તેમનું પાનું: જે હાથે લખેલા પાના પરથી આ પાનું બન્યું',
    theirPageLayer: 'તેમનું પાનું: જે હાથે લખેલા પાના પરથી આ પાનું બન્યું. કોમિકના પાના પર પાછા જવા Escape દબાવો.',
    handwrittenPage: 'હાથે લખેલું પાનું', handwrittenPageOf: 'હાથે લખેલું પાનું {n} / {total}',
    // Read to me (fn-readaloud)
    readToMe: 'મને વાંચીને સંભળાવો', playReading: 'ચલાવો', pauseReading: 'થોભો', previousLine: 'પાછલી લીટી', nextLine: 'આગલી લીટી', readingSpeed: 'વાંચવાની ઝડપ', stopReading: 'વાંચવાનું બંધ કરો', flagLine: 'આ લીટી પર નિશાન કરો', lineFlagged: 'નિશાન કર્યું'
  },
  pa: {
    pageTurnHelp: 'ਸਫ਼ੇ ਦਾ ਕਿਨਾਰਾ ਖਿੱਚੋ ਜਾਂ ਤੀਰਾਂ ਨਾਲ ਸਫ਼ੇ ਪਲਟੋ।', scrollHelp: 'ਕਾਮਿਕ ਨੂੰ ਉੱਪਰ-ਹੇਠਾਂ ਸਕ੍ਰੋਲ ਕਰੋ।',
    pageTurn: 'ਸਫ਼ਾ ਪਲਟੋ', singlePage: 'ਇੱਕ ਸਫ਼ਾ', facingPages: 'ਆਹਮੋ-ਸਾਹਮਣੇ ਸਫ਼ੇ',
    scroll: 'ਸਕ੍ਰੋਲ', page: 'ਪੰਨਾ', spread: 'ਦੋ ਪੰਨੇ', theEnd: 'ਸਮਾਪਤ।', previousPage: 'ਪਿਛਲਾ ਪੰਨਾ', nextPage: 'ਅਗਲਾ ਪੰਨਾ',
    fullScreen: 'ਪੂਰੀ ਸਕ੍ਰੀਨ', exitFullScreen: 'ਪੂਰੀ ਸਕ੍ਰੀਨ ਤੋਂ ਬਾਹਰ ਨਿਕਲੋ', language: 'ਭਾਸ਼ਾ', original: 'ਮੂਲ',
    readsRightToLeft: 'ਸੱਜੇ ਤੋਂ ਖੱਬੇ ਪੜ੍ਹੋ', untranslatedLines: 'ਅਜੇ ਅਨੁਵਾਦ ਨਹੀਂ ਹੋਏ: {n}', translatedPercent: '{n}% ਅਨੁਵਾਦਿਤ',
    close: 'ਬੰਦ ਕਰੋ', chooseLanguage: 'ਭਾਸ਼ਾ ਚੁਣੋ', cover: 'ਕਵਰ', pageOf: 'ਪੰਨਾ {n} / {total}', download: 'ਡਾਊਨਲੋਡ',
    share: 'ਸਾਂਝਾ ਕਰੋ', guidedView: 'ਗਾਈਡਡ ਵਿਊ', settings: 'ਸੈਟਿੰਗਾਂ', startReading: 'ਪੜ੍ਹਨਾ ਸ਼ੁਰੂ ਕਰੋ', readAgain: 'ਮੁੜ ਪੜ੍ਹੋ',
    pagesOf: 'ਪੰਨੇ {from}–{to} / {total}', insideCover: 'ਅੰਦਰਲਾ ਕਵਰ', chapterTitle: 'ਅਧਿਆਇ: {title}',
    transcript: 'ਪੰਨੇ ਦੀ ਲਿਖਤ', closeReader: 'ਰੀਡਰ ਬੰਦ ਕਰੋ', readerSettings: 'ਰੀਡਰ ਸੈਟਿੰਗਾਂ',
    onePageAtATime: 'ਇੱਕ ਵਾਰ ਵਿੱਚ ਇੱਕ ਪੰਨਾ', shareComic: 'ਇਹ ਕਾਮਿਕ ਸਾਂਝਾ ਕਰੋ', preparingDownload: 'ਡਾਊਨਲੋਡ ਤਿਆਰ ਹੋ ਰਿਹਾ ਹੈ…',
    preparing: 'ਤਿਆਰ ਹੋ ਰਿਹਾ ਹੈ…', preparingPdf: 'PDF ਤਿਆਰ ਹੋ ਰਹੀ ਹੈ…', startFromBeginning: 'ਸ਼ੁਰੂ ਤੋਂ ਪੜ੍ਹੋ',
    continueFromPage: 'ਪੰਨਾ {n} ਤੋਂ ਅੱਗੇ ਪੜ੍ਹੋ', linkCopied: 'ਲਿੰਕ ਕਾਪੀ ਹੋ ਗਿਆ', shareFailed: 'ਸਾਂਝਾ ਨਹੀਂ ਹੋ ਸਕਿਆ — ਐਡਰੈੱਸ ਬਾਰ ਤੋਂ ਲਿੰਕ ਕਾਪੀ ਕਰੋ।',
    pageLinkCopied: 'ਪੰਨੇ ਦਾ ਲਿੰਕ ਕਾਪੀ ਹੋ ਗਿਆ', pageLinkFailed: 'ਪੰਨੇ ਦਾ ਲਿੰਕ ਕਾਪੀ ਨਹੀਂ ਹੋ ਸਕਿਆ।', copyPageLink: 'ਪੰਨਾ {n} ਦਾ ਲਿੰਕ ਕਾਪੀ ਕਰੋ',
    fallbackFont: 'ਇਸ ਡਿਵਾਈਸ ’ਤੇ ਕੁਝ ਅੱਖਰ ਦੂਜੇ ਫੌਂਟ ਵਿੱਚ ਦਿਖ ਰਹੇ ਹਨ।', notDrawnYet: 'ਪੰਨਾ {n} ਅਜੇ ਬਣਿਆ ਨਹੀਂ — ਪੰਨਾ {shown} ਦਿਖਾ ਰਹੇ ਹਾਂ।', notDrawnYetCover: 'ਪੰਨਾ {n} ਅਜੇ ਬਣਿਆ ਨਹੀਂ — ਕਵਰ ਦਿਖਾ ਰਹੇ ਹਾਂ।',
    readingTitle: '{title} ਪੜ੍ਹ ਰਹੇ ਹੋ', openTitle: '{title} ਖੋਲ੍ਹੋ', swipeToOpen: 'ਖੋਲ੍ਹਣ ਲਈ ਸਵਾਈਪ ਜਾਂ ਟੈਪ ਕਰੋ',
    nothingToRead: 'ਅਜੇ ਪੜ੍ਹਨ ਲਈ ਕੁਝ ਨਹੀਂ', nothingToReadHint: 'ਪੰਨੇ ਬਣਦੇ ਹੀ ਇੱਥੇ ਦਿਖਣਗੇ।', readHere: 'ਇਸੇ ਪੰਨੇ ’ਤੇ ਪੜ੍ਹੋ',
    opening: 'ਖੁੱਲ੍ਹ ਰਿਹਾ ਹੈ…', more: 'ਹੋਰ', report: 'ਇਸ ਕਾਮਿਕ ਦੀ ਸ਼ਿਕਾਇਤ ਕਰੋ',
    madeWith: '{name} ਨਾਲ ਬਣਾਇਆ', coverOf: '{title} ਦਾ ਕਵਰ', loadingCover: 'ਕਵਰ ਲੋਡ ਹੋ ਰਿਹਾ ਹੈ',
    coverUnavailable: 'ਕਵਰ ਉਪਲਬਧ ਨਹੀਂ', byCreator: 'ਰਚਨਾਕਾਰ: {name}', pageCount: '{n} ਪੰਨੇ',
    onePage: '1 ਪੰਨਾ', createdBy: 'ਰਚਨਾਕਾਰ: {name}', starring: 'ਕਿਰਦਾਰ: {names}',
    upNext: 'ਅੱਗੇ', readNext: 'ਅਗਲਾ ਪੜ੍ਹੋ', nextIssue: 'ਅਗਲਾ: {label}',
    browseLibrary: 'ਲਾਇਬ੍ਰੇਰੀ ਦੇਖੋ', makeComicsLikeThis: 'ਇਹੋ ਜਿਹੇ ਕਾਮਿਕ ਬਣਾਓ', startComicLikeThis: 'ਇਹੋ ਜਿਹਾ ਕਾਮਿਕ ਸ਼ੁਰੂ ਕਰੋ', useThisLook: 'ਇਹ ਲੁੱਕ ਵਰਤੋ', startComicLike: '{title} ਵਰਗਾ ਕਾਮਿਕ ਸ਼ੁਰੂ ਕਰੋ', useLookOf: '{title} ਦਾ ਲੁੱਕ ਵਰਤੋ', useThisDesign: 'ਇਹ ਪੰਨਾ ਡਿਜ਼ਾਈਨ ਵਰਤੋ', useDesignOf: '{title} ਦਾ ਪੰਨਾ ਡਿਜ਼ਾਈਨ ਵਰਤੋ', readIn: '{name} ਵਿੱਚ ਪੜ੍ਹੋ',
    downloadPdf: 'PDF ਡਾਊਨਲੋਡ ਕਰੋ', downloadImages: 'ਪੰਨਿਆਂ ਦੀਆਂ ਤਸਵੀਰਾਂ ਡਾਊਨਲੋਡ ਕਰੋ (.zip)', downloadAll: 'ਸਾਰੀਆਂ {n} ਭਾਸ਼ਾਵਾਂ ਡਾਊਨਲੋਡ ਕਰੋ (.zip)',
    preparingImages: 'ਪੰਨਿਆਂ ਦੀਆਂ ਤਸਵੀਰਾਂ ਤਿਆਰ ਹੋ ਰਹੀਆਂ ਹਨ…', preparingAll: 'ਸਾਰੀਆਂ ਭਾਸ਼ਾਵਾਂ ਤਿਆਰ ਹੋ ਰਹੀਆਂ ਹਨ…', dismiss: 'ਹਟਾਓ',
    theirPage: 'ਉਹਨਾਂ ਦਾ ਪੰਨਾ', backToComicPage: 'ਕਾਮਿਕ ਦੇ ਪੰਨੇ ’ਤੇ ਵਾਪਸ ਜਾਓ',
    theirPageSheet: 'ਉਹਨਾਂ ਦਾ ਪੰਨਾ: ਉਹ ਹੱਥ ਨਾਲ ਲਿਖਿਆ ਪੰਨਾ ਜਿਸ ਤੋਂ ਇਹ ਪੰਨਾ ਬਣਿਆ',
    theirPageLayer: 'ਉਹਨਾਂ ਦਾ ਪੰਨਾ: ਉਹ ਹੱਥ ਨਾਲ ਲਿਖਿਆ ਪੰਨਾ ਜਿਸ ਤੋਂ ਇਹ ਪੰਨਾ ਬਣਿਆ। ਕਾਮਿਕ ਦੇ ਪੰਨੇ ’ਤੇ ਵਾਪਸ ਜਾਣ ਲਈ Escape ਦਬਾਓ।',
    handwrittenPage: 'ਹੱਥ ਨਾਲ ਲਿਖਿਆ ਪੰਨਾ', handwrittenPageOf: 'ਹੱਥ ਨਾਲ ਲਿਖਿਆ ਪੰਨਾ {n} / {total}',
    // Read to me (fn-readaloud)
    readToMe: 'ਮੈਨੂੰ ਪੜ੍ਹ ਕੇ ਸੁਣਾਓ', playReading: 'ਚਲਾਓ', pauseReading: 'ਰੋਕੋ', previousLine: 'ਪਿਛਲੀ ਲਾਈਨ', nextLine: 'ਅਗਲੀ ਲਾਈਨ', readingSpeed: 'ਪੜ੍ਹਨ ਦੀ ਗਤੀ', stopReading: 'ਪੜ੍ਹਨਾ ਬੰਦ ਕਰੋ', flagLine: 'ਇਸ ਲਾਈਨ ਤੇ ਨਿਸ਼ਾਨ ਲਗਾਓ', lineFlagged: 'ਨਿਸ਼ਾਨ ਲੱਗਿਆ'
  },
  ur: {
    pageTurnHelp: 'صفحے کا کنارہ کھینچیں یا تیروں سے صفحے پلٹیں۔', scrollHelp: 'کامک کو اوپر نیچے اسکرول کریں۔',
    pageTurn: 'صفحہ پلٹیں', singlePage: 'ایک صفحہ', facingPages: 'آمنے سامنے صفحات',
    scroll: 'اسکرول', page: 'صفحہ', spread: 'دو صفحات', theEnd: 'ختم۔', previousPage: 'پچھلا صفحہ', nextPage: 'اگلا صفحہ',
    fullScreen: 'پوری اسکرین', exitFullScreen: 'پوری اسکرین سے باہر نکلیں', language: 'زبان', original: 'اصل',
    readsRightToLeft: 'دائیں سے بائیں پڑھیں', untranslatedLines: 'ابھی ترجمہ نہیں ہوا: {n}', translatedPercent: '{n}% ترجمہ شدہ',
    close: 'بند کریں', chooseLanguage: 'زبان منتخب کریں', cover: 'سرورق', pageOf: 'صفحہ {n} / {total}', download: 'ڈاؤن لوڈ',
    share: 'شیئر کریں', guidedView: 'رہنمائی منظر', settings: 'ترتیبات', startReading: 'پڑھنا شروع کریں', readAgain: 'دوبارہ پڑھیں',
    pagesOf: 'صفحات {from}–{to} / {total}', insideCover: 'اندرونی سرورق', chapterTitle: 'باب: {title}',
    transcript: 'صفحے کا متن', closeReader: 'ریڈر بند کریں', readerSettings: 'ریڈر کی ترتیبات',
    onePageAtATime: 'ایک وقت میں ایک صفحہ', shareComic: 'یہ کامک شیئر کریں', preparingDownload: 'ڈاؤن لوڈ تیار ہو رہا ہے…',
    preparing: 'تیار ہو رہا ہے…', preparingPdf: 'PDF تیار ہو رہی ہے…', startFromBeginning: 'شروع سے پڑھیں',
    continueFromPage: 'صفحہ {n} سے آگے پڑھیں', linkCopied: 'لنک کاپی ہو گیا', shareFailed: 'شیئر نہیں ہو سکا — ایڈریس بار سے لنک کاپی کریں۔',
    pageLinkCopied: 'صفحے کا لنک کاپی ہو گیا', pageLinkFailed: 'صفحے کا لنک کاپی نہیں ہو سکا۔', copyPageLink: 'صفحہ {n} کا لنک کاپی کریں',
    fallbackFont: 'اس ڈیوائس پر کچھ حروف متبادل فونٹ میں دکھ رہے ہیں۔', notDrawnYet: 'صفحہ {n} ابھی نہیں بنا — صفحہ {shown} دکھایا جا رہا ہے۔', notDrawnYetCover: 'صفحہ {n} ابھی نہیں بنا — سرورق دکھایا جا رہا ہے۔',
    readingTitle: '{title} پڑھ رہے ہیں', openTitle: '{title} کھولیں', swipeToOpen: 'کھولنے کے لیے سوائپ یا ٹیپ کریں',
    nothingToRead: 'ابھی پڑھنے کو کچھ نہیں', nothingToReadHint: 'صفحات بنتے ہی یہاں نظر آئیں گے۔', readHere: 'اسی صفحے پر پڑھیں',
    opening: 'کھل رہا ہے…', more: 'مزید', report: 'اس کامک کی شکایت کریں',
    madeWith: '{name} سے بنایا گیا', coverOf: '{title} کا سرورق', loadingCover: 'سرورق لوڈ ہو رہا ہے',
    coverUnavailable: 'سرورق دستیاب نہیں', byCreator: 'تخلیق: {name}', pageCount: '{n} صفحات',
    onePage: 'ایک صفحہ', createdBy: 'تخلیق: {name}', starring: 'کردار: {names}',
    upNext: 'اگلا', readNext: 'اگلا پڑھیں', nextIssue: 'اگلا: {label}',
    browseLibrary: 'لائبریری دیکھیں', makeComicsLikeThis: 'ایسے کامکس بنائیں', startComicLikeThis: 'ایسا کامک شروع کریں', useThisLook: 'یہ انداز اپنائیں', startComicLike: '{title} جیسا کامک شروع کریں', useLookOf: '{title} کا انداز اپنائیں', useThisDesign: 'یہ صفحہ ڈیزائن اپنائیں', useDesignOf: '{title} کا صفحہ ڈیزائن اپنائیں', readIn: '{name} میں پڑھیں',
    downloadPdf: 'PDF ڈاؤن لوڈ کریں', downloadImages: 'صفحات کی تصاویر ڈاؤن لوڈ کریں (.zip)', downloadAll: 'تمام {n} زبانیں ڈاؤن لوڈ کریں (.zip)',
    preparingImages: 'صفحات کی تصاویر تیار ہو رہی ہیں…', preparingAll: 'تمام زبانیں تیار ہو رہی ہیں…', dismiss: 'ہٹائیں',
    theirPage: 'ان کا صفحہ', backToComicPage: 'کامک کے صفحے پر واپس جائیں',
    theirPageSheet: 'ان کا صفحہ: وہ ہاتھ سے لکھا صفحہ جس سے یہ صفحہ بنا',
    theirPageLayer: 'ان کا صفحہ: وہ ہاتھ سے لکھا صفحہ جس سے یہ صفحہ بنا۔ کامک کے صفحے پر واپس جانے کے لیے Escape دبائیں۔',
    handwrittenPage: 'ہاتھ سے لکھا صفحہ', handwrittenPageOf: 'ہاتھ سے لکھا صفحہ {n} / {total}',
    // Read to me (fn-readaloud)
    readToMe: 'مجھے پڑھ کر سناؤ', playReading: 'چلائیں', pauseReading: 'روکیں', previousLine: 'پچھلی سطر', nextLine: 'اگلی سطر', readingSpeed: 'پڑھنے کی رفتار', stopReading: 'پڑھنا بند کریں', flagLine: 'اس سطر پر نشان لگائیں', lineFlagged: 'نشان لگ گیا'
  },
  es: {
    pageTurnHelp: 'Arrastra el borde de la página o usa las flechas para pasar de página.', scrollHelp: 'Desplázate verticalmente por el cómic.',
    pageTurn: 'Pasar página', singlePage: 'Una página', facingPages: 'Páginas enfrentadas',
    scroll: 'Desplazar', page: 'Página', spread: 'Doble página', theEnd: 'Fin.', previousPage: 'Página anterior', nextPage: 'Página siguiente',
    fullScreen: 'Pantalla completa', exitFullScreen: 'Salir de pantalla completa', language: 'Idioma', original: 'Original',
    readsRightToLeft: 'Se lee de derecha a izquierda', untranslatedLines: 'Sin traducir: {n}', translatedPercent: '{n} % traducido',
    close: 'Cerrar', chooseLanguage: 'Elige un idioma', cover: 'Portada', pageOf: 'Página {n} de {total}', download: 'Descargar',
    share: 'Compartir', guidedView: 'Vista guiada', settings: 'Ajustes', startReading: 'Empezar a leer', readAgain: 'Leer de nuevo',
    pagesOf: 'Páginas {from}–{to} de {total}', insideCover: 'Interior de portada', chapterTitle: 'Capítulo: {title}',
    transcript: 'Texto de la página', closeReader: 'Cerrar el lector', readerSettings: 'Ajustes del lector',
    onePageAtATime: 'Una página a la vez', shareComic: 'Compartir este cómic', preparingDownload: 'Preparando la descarga…',
    preparing: 'Preparando…', preparingPdf: 'Preparando el PDF…', startFromBeginning: 'Empezar desde el principio',
    continueFromPage: 'Seguir desde la página {n}', linkCopied: 'Enlace copiado', shareFailed: 'No se pudo compartir: copia el enlace de la barra de direcciones.',
    pageLinkCopied: 'Enlace a la página copiado', pageLinkFailed: 'No se pudo copiar el enlace a la página.', copyPageLink: 'Copiar enlace a la página {n}',
    fallbackFont: 'Parte de la rotulación usa una fuente alternativa en este dispositivo.', notDrawnYet: 'La página {n} aún no está dibujada; se muestra la página {shown}.', notDrawnYetCover: 'La página {n} aún no está dibujada; se muestra la portada.',
    readingTitle: 'Leyendo {title}', openTitle: 'Abrir {title}', swipeToOpen: 'Desliza o toca para abrir',
    nothingToRead: 'Aún no hay nada que leer', nothingToReadHint: 'Las páginas aparecerán aquí en cuanto se dibujen.', readHere: 'Leer en esta página',
    opening: 'Abriendo…', more: 'Más', report: 'Denunciar este cómic',
    madeWith: 'Hecho con {name}', coverOf: 'Portada de {title}', loadingCover: 'Cargando la portada',
    coverUnavailable: 'Portada no disponible', byCreator: 'de {name}', pageCount: '{n} páginas',
    onePage: '1 página', createdBy: 'Creado por {name}', starring: 'Con {names}',
    upNext: 'A continuación', readNext: 'Leer el siguiente', nextIssue: 'Siguiente: {label}',
    browseLibrary: 'Explorar la Biblioteca', makeComicsLikeThis: 'Crea cómics como este', startComicLikeThis: 'Empieza un cómic como este', useThisLook: 'Usa este estilo', startComicLike: 'Empieza un cómic como {title}', useLookOf: 'Usa el estilo de {title}', useThisDesign: 'Usa este diseño de página', useDesignOf: 'Usa el diseño de página de {title}', readIn: 'Leer en {name}',
    downloadPdf: 'Descargar PDF', downloadImages: 'Descargar las imágenes de las páginas (.zip)', downloadAll: 'Descargar los {n} idiomas (.zip)',
    preparingImages: 'Preparando las imágenes de las páginas…', preparingAll: 'Preparando todos los idiomas…', dismiss: 'Descartar',
    theirPage: 'Su página', backToComicPage: 'Volver a la página del cómic',
    theirPageSheet: 'Su página: la página escrita a mano de la que salió esta',
    theirPageLayer: 'Su página: la página escrita a mano de la que salió esta. Pulsa Escape para volver a la página del cómic.',
    handwrittenPage: 'La página escrita a mano', handwrittenPageOf: 'Página escrita a mano {n} de {total}',
    // Read to me (fn-readaloud)
    readToMe: 'Léemelo', playReading: 'Reproducir', pauseReading: 'Pausa', previousLine: 'Línea anterior', nextLine: 'Línea siguiente', readingSpeed: 'Velocidad de lectura', stopReading: 'Dejar de leer', flagLine: 'Marcar esta línea', lineFlagged: 'Marcada'
  },
  fr: {
    pageTurnHelp: 'Faites glisser le bord d’une page ou utilisez les flèches pour la tourner.', scrollHelp: 'Faites défiler la bande dessinée verticalement.',
    pageTurn: 'Tourner la page', singlePage: 'Une page', facingPages: 'Pages en vis-à-vis',
    scroll: 'Défilement', page: 'Page', spread: 'Double page', theEnd: 'Fin.', previousPage: 'Page précédente', nextPage: 'Page suivante',
    fullScreen: 'Plein écran', exitFullScreen: 'Quitter le plein écran', language: 'Langue', original: 'Original',
    readsRightToLeft: 'Se lit de droite à gauche', untranslatedLines: `Pas encore traduites${NNBSP}: {n}`, translatedPercent: `{n}${NNBSP}% traduit`,
    close: 'Fermer', chooseLanguage: 'Choisir une langue', cover: 'Couverture', pageOf: 'Page {n} sur {total}', download: 'Télécharger',
    share: 'Partager', guidedView: 'Lecture guidée', settings: 'Réglages', startReading: 'Commencer la lecture', readAgain: 'Relire',
    pagesOf: 'Pages {from}–{to} sur {total}', insideCover: 'Intérieur de couverture', chapterTitle: `Chapitre${NNBSP}: {title}`,
    transcript: 'Texte de la page', closeReader: 'Fermer la liseuse', readerSettings: 'Réglages de lecture',
    onePageAtATime: 'Une page à la fois', shareComic: 'Partager cette BD', preparingDownload: 'Préparation du téléchargement…',
    preparing: 'Préparation…', preparingPdf: 'Préparation du PDF…', startFromBeginning: 'Reprendre du début',
    continueFromPage: 'Reprendre à la page {n}', linkCopied: 'Lien copié', shareFailed: 'Partage impossible — copiez le lien depuis la barre d’adresse.',
    pageLinkCopied: 'Lien vers la page copié', pageLinkFailed: 'Impossible de copier le lien vers la page.', copyPageLink: 'Copier le lien vers la page {n}',
    fallbackFont: 'Une partie du lettrage utilise une police de remplacement sur cet appareil.', notDrawnYet: 'La page {n} n’est pas encore dessinée — affichage de la page {shown}.', notDrawnYetCover: 'La page {n} n’est pas encore dessinée — affichage de la couverture.',
    readingTitle: 'Lecture de {title}', openTitle: 'Ouvrir {title}', swipeToOpen: 'Balayez ou touchez pour ouvrir',
    nothingToRead: 'Rien à lire pour le moment', nothingToReadHint: 'Les pages apparaissent ici dès qu’elles sont dessinées.', readHere: 'Lire sur cette page',
    opening: 'Ouverture…', more: 'Plus', report: 'Signaler cette BD',
    madeWith: 'Créé avec {name}', coverOf: 'Couverture de {title}', loadingCover: 'Chargement de la couverture',
    coverUnavailable: 'Couverture indisponible', byCreator: 'par {name}', pageCount: '{n} pages',
    onePage: '1 page', createdBy: 'Créé par {name}', starring: 'Avec {names}',
    upNext: 'À suivre', readNext: 'Lire la suite', nextIssue: `Suivant${NNBSP}: {label}`,
    browseLibrary: 'Parcourir la Bibliothèque', makeComicsLikeThis: 'Créez des BD comme celle-ci', startComicLikeThis: 'Commencez une BD comme celle-ci', useThisLook: 'Utilisez ce style', startComicLike: 'Commencez une BD comme {title}', useLookOf: 'Utilisez le style de {title}', useThisDesign: 'Utilisez cette mise en page', useDesignOf: 'Utilisez la mise en page de {title}', readIn: 'Lire en {name}',
    downloadPdf: 'Télécharger le PDF', downloadImages: 'Télécharger les images des pages (.zip)', downloadAll: 'Télécharger les {n} langues (.zip)',
    preparingImages: 'Préparation des images des pages…', preparingAll: 'Préparation de toutes les langues…', dismiss: 'Masquer',
    theirPage: 'Page d’origine', backToComicPage: 'Revenir à la page de la BD',
    theirPageSheet: `Page d’origine${NNBSP}: la page manuscrite d’où vient cette page`,
    theirPageLayer: `Page d’origine${NNBSP}: la page manuscrite d’où vient cette page. Appuyez sur Échap pour revenir à la page de la BD.`,
    handwrittenPage: 'La page manuscrite', handwrittenPageOf: 'Page manuscrite {n} sur {total}',
    // Read to me (fn-readaloud)
    readToMe: 'Lis-le-moi', playReading: 'Lecture', pauseReading: 'Pause', previousLine: 'Ligne précédente', nextLine: 'Ligne suivante', readingSpeed: 'Vitesse de lecture', stopReading: 'Arrêter la lecture', flagLine: 'Signaler cette ligne', lineFlagged: 'Signalée'
  },
  pt: {
    pageTurnHelp: 'Arraste a borda da página ou use as setas para virar.', scrollHelp: 'Role a história na vertical.',
    pageTurn: 'Virar página', singlePage: 'Uma página', facingPages: 'Páginas lado a lado',
    scroll: 'Rolagem', page: 'Página', spread: 'Página dupla', theEnd: 'Fim.', previousPage: 'Página anterior', nextPage: 'Próxima página',
    fullScreen: 'Tela cheia', exitFullScreen: 'Sair da tela cheia', language: 'Idioma', original: 'Original',
    readsRightToLeft: 'Lê-se da direita para a esquerda', untranslatedLines: 'Ainda sem tradução: {n}', translatedPercent: '{n}% traduzido',
    close: 'Fechar', chooseLanguage: 'Escolha um idioma', cover: 'Capa', pageOf: 'Página {n} de {total}', download: 'Baixar',
    share: 'Compartilhar', guidedView: 'Visão guiada', settings: 'Configurações', startReading: 'Começar a ler', readAgain: 'Ler de novo',
    pagesOf: 'Páginas {from}–{to} de {total}', insideCover: 'Verso da capa', chapterTitle: 'Capítulo: {title}',
    transcript: 'Texto da página', closeReader: 'Fechar o leitor', readerSettings: 'Configurações do leitor',
    onePageAtATime: 'Uma página por vez', shareComic: 'Compartilhar esta HQ', preparingDownload: 'Preparando o download…',
    preparing: 'Preparando…', preparingPdf: 'Preparando o PDF…', startFromBeginning: 'Começar do início',
    continueFromPage: 'Continuar da página {n}', linkCopied: 'Link copiado', shareFailed: 'Não foi possível compartilhar — copie o link da barra de endereço.',
    pageLinkCopied: 'Link da página copiado', pageLinkFailed: 'Não foi possível copiar o link da página.', copyPageLink: 'Copiar link da página {n}',
    fallbackFont: 'Parte do letreiramento usa uma fonte alternativa neste dispositivo.', notDrawnYet: 'A página {n} ainda não foi desenhada — mostrando a página {shown}.', notDrawnYetCover: 'A página {n} ainda não foi desenhada — mostrando a capa.',
    readingTitle: 'Lendo {title}', openTitle: 'Abrir {title}', swipeToOpen: 'Deslize ou toque para abrir',
    nothingToRead: 'Ainda não há nada para ler', nothingToReadHint: 'As páginas aparecem aqui assim que forem desenhadas.', readHere: 'Ler nesta página',
    opening: 'Abrindo…', more: 'Mais', report: 'Denunciar esta HQ',
    madeWith: 'Feito com {name}', coverOf: 'Capa de {title}', loadingCover: 'Carregando a capa',
    coverUnavailable: 'Capa indisponível', byCreator: 'por {name}', pageCount: '{n} páginas',
    onePage: '1 página', createdBy: 'Criado por {name}', starring: 'Com {names}',
    upNext: 'A seguir', readNext: 'Ler a próxima', nextIssue: 'Próxima: {label}',
    browseLibrary: 'Explorar a Biblioteca', makeComicsLikeThis: 'Crie HQs como esta', startComicLikeThis: 'Comece uma HQ como esta', useThisLook: 'Use este visual', startComicLike: 'Comece uma HQ como {title}', useLookOf: 'Use o visual de {title}', useThisDesign: 'Use este design de página', useDesignOf: 'Use o design de página de {title}', readIn: 'Ler em {name}',
    downloadPdf: 'Baixar PDF', downloadImages: 'Baixar as imagens das páginas (.zip)', downloadAll: 'Baixar os {n} idiomas (.zip)',
    preparingImages: 'Preparando as imagens das páginas…', preparingAll: 'Preparando todos os idiomas…', dismiss: 'Dispensar',
    theirPage: 'Página original', backToComicPage: 'Voltar à página da HQ',
    theirPageSheet: 'Página original: a página escrita à mão de onde veio esta',
    theirPageLayer: 'Página original: a página escrita à mão de onde veio esta. Pressione Esc para voltar à página da HQ.',
    handwrittenPage: 'A página escrita à mão', handwrittenPageOf: 'Página escrita à mão {n} de {total}',
    // Read to me (fn-readaloud)
    readToMe: 'Leia para mim', playReading: 'Reproduzir', pauseReading: 'Pausar', previousLine: 'Linha anterior', nextLine: 'Próxima linha', readingSpeed: 'Velocidade de leitura', stopReading: 'Parar a leitura', flagLine: 'Marcar esta linha', lineFlagged: 'Marcada'
  },
  de: {
    pageTurnHelp: 'Ziehe am Seitenrand oder blättere mit den Pfeilen.', scrollHelp: 'Scrolle senkrecht durch den Comic.',
    pageTurn: 'Umblättern', singlePage: 'Einzelseite', facingPages: 'Doppelseite',
    scroll: 'Scrollen', page: 'Seite', spread: 'Doppelseite', theEnd: 'Ende.', previousPage: 'Vorherige Seite', nextPage: 'Nächste Seite',
    fullScreen: 'Vollbild', exitFullScreen: 'Vollbild beenden', language: 'Sprache', original: 'Original',
    readsRightToLeft: 'Wird von rechts nach links gelesen', untranslatedLines: 'Noch nicht übersetzt: {n}', translatedPercent: `{n}${NNBSP}% übersetzt`,
    close: 'Schließen', chooseLanguage: 'Sprache wählen', cover: 'Cover', pageOf: 'Seite {n} von {total}', download: 'Herunterladen',
    share: 'Teilen', guidedView: 'Geführte Ansicht', settings: 'Einstellungen', startReading: 'Lesen beginnen', readAgain: 'Nochmal lesen',
    pagesOf: 'Seiten {from}–{to} von {total}', insideCover: 'Innenseite des Covers', chapterTitle: 'Kapitel: {title}',
    transcript: 'Text der Seite', closeReader: 'Leseansicht schließen', readerSettings: 'Leseeinstellungen',
    onePageAtATime: 'Eine Seite auf einmal', shareComic: 'Diesen Comic teilen', preparingDownload: 'Download wird vorbereitet…',
    preparing: 'Wird vorbereitet…', preparingPdf: 'PDF wird vorbereitet…', startFromBeginning: 'Von vorn beginnen',
    continueFromPage: 'Weiter ab Seite {n}', linkCopied: 'Link kopiert', shareFailed: 'Teilen nicht möglich – kopiere den Link aus der Adressleiste.',
    pageLinkCopied: 'Link zur Seite kopiert', pageLinkFailed: 'Link zur Seite konnte nicht kopiert werden.', copyPageLink: 'Link zu Seite {n} kopieren',
    fallbackFont: 'Ein Teil des Letterings nutzt auf diesem Gerät eine Ersatzschrift.', notDrawnYet: 'Seite {n} ist noch nicht gezeichnet – Seite {shown} wird angezeigt.', notDrawnYetCover: 'Seite {n} ist noch nicht gezeichnet – das Cover wird angezeigt.',
    readingTitle: 'Du liest {title}', openTitle: '{title} öffnen', swipeToOpen: 'Zum Öffnen wischen oder tippen',
    nothingToRead: 'Noch nichts zu lesen', nothingToReadHint: 'Seiten erscheinen hier, sobald sie gezeichnet sind.', readHere: 'Auf dieser Seite lesen',
    opening: 'Wird geöffnet…', more: 'Mehr', report: 'Diesen Comic melden',
    madeWith: 'Erstellt mit {name}', coverOf: 'Cover von {title}', loadingCover: 'Cover wird geladen',
    coverUnavailable: 'Cover nicht verfügbar', byCreator: 'von {name}', pageCount: '{n} Seiten',
    onePage: '1 Seite', createdBy: 'Erstellt von {name}', starring: 'Mit {names}',
    upNext: 'Als Nächstes', readNext: 'Weiterlesen', nextIssue: 'Weiter: {label}',
    browseLibrary: 'Bibliothek durchsuchen', makeComicsLikeThis: 'Erstelle Comics wie diesen', startComicLikeThis: 'Starte einen Comic wie diesen', useThisLook: 'Diesen Look verwenden', startComicLike: 'Starte einen Comic wie {title}', useLookOf: 'Den Look von {title} verwenden', useThisDesign: 'Dieses Seitendesign verwenden', useDesignOf: 'Das Seitendesign von {title} verwenden', readIn: 'Auf {name} lesen',
    downloadPdf: 'PDF herunterladen', downloadImages: 'Seitenbilder herunterladen (.zip)', downloadAll: 'Alle {n} Sprachen herunterladen (.zip)',
    preparingImages: 'Seitenbilder werden vorbereitet…', preparingAll: 'Alle Sprachen werden vorbereitet…', dismiss: 'Ausblenden',
    theirPage: 'Originalseite', backToComicPage: 'Zurück zur Comicseite',
    theirPageSheet: 'Originalseite: die handgeschriebene Seite, aus der diese Seite entstand',
    theirPageLayer: 'Originalseite: die handgeschriebene Seite, aus der diese Seite entstand. Mit Esc geht es zurück zur Comicseite.',
    handwrittenPage: 'Die handgeschriebene Seite', handwrittenPageOf: 'Handgeschriebene Seite {n} von {total}',
    // Read to me (fn-readaloud)
    readToMe: 'Vorlesen', playReading: 'Abspielen', pauseReading: 'Pause', previousLine: 'Vorherige Zeile', nextLine: 'Nächste Zeile', readingSpeed: 'Lesetempo', stopReading: 'Vorlesen beenden', flagLine: 'Diese Zeile markieren', lineFlagged: 'Markiert'
  },
  id: {
    pageTurnHelp: 'Tarik tepi halaman atau gunakan panah untuk membalik halaman.', scrollHelp: 'Gulir komik secara vertikal.',
    pageTurn: 'Balik halaman', singlePage: 'Satu halaman', facingPages: 'Dua halaman berhadapan',
    scroll: 'Gulir', page: 'Halaman', spread: 'Dua halaman', theEnd: 'Tamat.', previousPage: 'Halaman sebelumnya', nextPage: 'Halaman berikutnya',
    fullScreen: 'Layar penuh', exitFullScreen: 'Keluar dari layar penuh', language: 'Bahasa', original: 'Asli',
    readsRightToLeft: 'Dibaca dari kanan ke kiri', untranslatedLines: 'Belum diterjemahkan: {n}', translatedPercent: '{n}% diterjemahkan',
    close: 'Tutup', chooseLanguage: 'Pilih bahasa', cover: 'Sampul', pageOf: 'Halaman {n} dari {total}', download: 'Unduh',
    share: 'Bagikan', guidedView: 'Tampilan terpandu', settings: 'Pengaturan', startReading: 'Mulai membaca', readAgain: 'Baca lagi',
    pagesOf: 'Halaman {from}–{to} dari {total}', insideCover: 'Sampul dalam', chapterTitle: 'Bab: {title}',
    transcript: 'Teks halaman', closeReader: 'Tutup pembaca', readerSettings: 'Pengaturan pembaca',
    onePageAtATime: 'Satu halaman sekaligus', shareComic: 'Bagikan komik ini', preparingDownload: 'Menyiapkan unduhan…',
    preparing: 'Menyiapkan…', preparingPdf: 'Menyiapkan PDF…', startFromBeginning: 'Mulai dari awal',
    continueFromPage: 'Lanjutkan dari halaman {n}', linkCopied: 'Tautan disalin', shareFailed: 'Tidak bisa membagikan — salin tautan dari bilah alamat.',
    pageLinkCopied: 'Tautan halaman disalin', pageLinkFailed: 'Tidak bisa menyalin tautan halaman.', copyPageLink: 'Salin tautan ke halaman {n}',
    fallbackFont: 'Sebagian huruf memakai font pengganti di perangkat ini.', notDrawnYet: 'Halaman {n} belum digambar — menampilkan halaman {shown}.', notDrawnYetCover: 'Halaman {n} belum digambar — menampilkan sampul.',
    readingTitle: 'Membaca {title}', openTitle: 'Buka {title}', swipeToOpen: 'Geser atau ketuk untuk membuka',
    nothingToRead: 'Belum ada yang bisa dibaca', nothingToReadHint: 'Halaman muncul di sini begitu selesai digambar.', readHere: 'Baca di halaman ini',
    opening: 'Membuka…', more: 'Lainnya', report: 'Laporkan komik ini',
    madeWith: 'Dibuat dengan {name}', coverOf: 'Sampul {title}', loadingCover: 'Memuat sampul',
    coverUnavailable: 'Sampul tidak tersedia', byCreator: 'oleh {name}', pageCount: '{n} halaman',
    onePage: '1 halaman', createdBy: 'Dibuat oleh {name}', starring: 'Dibintangi {names}',
    upNext: 'Berikutnya', readNext: 'Baca berikutnya', nextIssue: 'Berikutnya: {label}',
    browseLibrary: 'Jelajahi Perpustakaan', makeComicsLikeThis: 'Buat komik seperti ini', startComicLikeThis: 'Mulai komik seperti ini', useThisLook: 'Pakai tampilan ini', startComicLike: 'Mulai komik seperti {title}', useLookOf: 'Pakai tampilan {title}', useThisDesign: 'Pakai desain halaman ini', useDesignOf: 'Pakai desain halaman {title}', readIn: 'Baca dalam {name}',
    downloadPdf: 'Unduh PDF', downloadImages: 'Unduh gambar halaman (.zip)', downloadAll: 'Unduh semua {n} bahasa (.zip)',
    preparingImages: 'Menyiapkan gambar halaman…', preparingAll: 'Menyiapkan semua bahasa…', dismiss: 'Abaikan',
    theirPage: 'Halaman mereka', backToComicPage: 'Kembali ke halaman komik',
    theirPageSheet: 'Halaman mereka: halaman tulisan tangan asal halaman ini',
    theirPageLayer: 'Halaman mereka: halaman tulisan tangan asal halaman ini. Tekan Escape untuk kembali ke halaman komik.',
    handwrittenPage: 'Halaman tulisan tangan', handwrittenPageOf: 'Halaman tulisan tangan {n} dari {total}',
    // Read to me (fn-readaloud)
    readToMe: 'Bacakan untukku', playReading: 'Putar', pauseReading: 'Jeda', previousLine: 'Baris sebelumnya', nextLine: 'Baris berikutnya', readingSpeed: 'Kecepatan membaca', stopReading: 'Berhenti membaca', flagLine: 'Tandai baris ini', lineFlagged: 'Ditandai'
  },
  ja: {
    pageTurnHelp: 'ページの端をドラッグするか、矢印でページをめくります。', scrollHelp: '縦にスクロールして読みます。',
    pageTurn: 'ページめくり', singlePage: '単ページ', facingPages: '見開き',
    scroll: 'スクロール', page: 'ページ', spread: '見開き', theEnd: 'おしまい。', previousPage: '前のページ', nextPage: '次のページ',
    fullScreen: '全画面', exitFullScreen: '全画面を終了', language: '言語', original: 'オリジナル',
    readsRightToLeft: '右から左に読みます', untranslatedLines: '未翻訳：{n}', translatedPercent: '{n}% 翻訳済み',
    close: '閉じる', chooseLanguage: '言語を選ぶ', cover: '表紙', pageOf: '{n} / {total} ページ', download: 'ダウンロード',
    share: '共有', guidedView: 'ガイドビュー', settings: '設定', startReading: '読みはじめる', readAgain: 'もう一度読む',
    pagesOf: '{from}–{to} / {total} ページ', insideCover: '表紙の裏', chapterTitle: '章：{title}',
    transcript: 'ページの文字', closeReader: 'リーダーを閉じる', readerSettings: 'リーダーの設定',
    onePageAtATime: '1ページずつ', shareComic: 'このマンガを共有', preparingDownload: 'ダウンロードを準備中…',
    preparing: '準備中…', preparingPdf: 'PDFを準備中…', startFromBeginning: '最初から読む',
    continueFromPage: '{n}ページから続きを読む', linkCopied: 'リンクをコピーしました', shareFailed: '共有できませんでした。アドレスバーからリンクをコピーしてください。',
    pageLinkCopied: 'ページのリンクをコピーしました', pageLinkFailed: 'ページのリンクをコピーできませんでした。', copyPageLink: '{n}ページへのリンクをコピー',
    fallbackFont: 'この端末では一部の文字が代替フォントで表示されています。', notDrawnYet: '{n}ページはまだ描かれていません。{shown}ページを表示しています。', notDrawnYetCover: '{n}ページはまだ描かれていません。表紙を表示しています。',
    readingTitle: '{title}を読んでいます', openTitle: '{title}を開く', swipeToOpen: 'スワイプかタップで開きます',
    nothingToRead: 'まだ読めるページがありません', nothingToReadHint: 'ページは描き上がるとここに表示されます。', readHere: 'このページで読む',
    opening: '開いています…', more: 'その他', report: 'このマンガを報告',
    madeWith: '{name}で制作', coverOf: '{title}の表紙', loadingCover: '表紙を読み込み中',
    coverUnavailable: '表紙を表示できません', byCreator: '作：{name}', pageCount: '{n}ページ',
    onePage: '1ページ', createdBy: '作：{name}', starring: '登場人物：{names}',
    upNext: '次の作品', readNext: '次を読む', nextIssue: '次：{label}',
    browseLibrary: 'ライブラリを見る', makeComicsLikeThis: 'こんなマンガを作ろう', startComicLikeThis: 'こんなマンガを始める', useThisLook: 'この絵柄を使う', startComicLike: '{title}のようなマンガを始める', useLookOf: '{title}の絵柄を使う', useThisDesign: 'このページデザインを使う', useDesignOf: '{title}のページデザインを使う', readIn: '{name}で読む',
    downloadPdf: 'PDFをダウンロード', downloadImages: 'ページ画像をダウンロード（.zip）', downloadAll: '全{n}言語をダウンロード（.zip）',
    preparingImages: 'ページ画像を準備中…', preparingAll: 'すべての言語を準備中…', dismiss: '閉じる',
    theirPage: 'もとのページ', backToComicPage: 'マンガのページに戻る',
    theirPageSheet: 'もとのページ：このページのもとになった手書きのページ',
    theirPageLayer: 'もとのページ：このページのもとになった手書きのページ。Esc キーでマンガのページに戻ります。',
    handwrittenPage: '手書きのページ', handwrittenPageOf: '手書きのページ {n} / {total}',
    // Read to me (fn-readaloud)
    readToMe: '読み聞かせ', playReading: '再生', pauseReading: '一時停止', previousLine: '前のせりふ', nextLine: '次のせりふ', readingSpeed: '読む速さ', stopReading: '読み上げを止める', flagLine: 'このせりふに印をつける', lineFlagged: '印をつけました'
  },
  ko: {
    pageTurnHelp: '페이지 가장자리를 끌거나 화살표로 페이지를 넘깁니다.', scrollHelp: '세로로 스크롤하여 만화를 읽습니다.',
    pageTurn: '페이지 넘기기', singlePage: '한 페이지', facingPages: '두 페이지',
    scroll: '스크롤', page: '페이지', spread: '두 쪽 보기', theEnd: '끝.', previousPage: '이전 페이지', nextPage: '다음 페이지',
    fullScreen: '전체 화면', exitFullScreen: '전체 화면 종료', language: '언어', original: '원문',
    readsRightToLeft: '오른쪽에서 왼쪽으로 읽어요', untranslatedLines: '아직 번역되지 않음: {n}', translatedPercent: '{n}% 번역됨',
    close: '닫기', chooseLanguage: '언어 선택', cover: '표지', pageOf: '{total}쪽 중 {n}쪽', download: '다운로드',
    share: '공유', guidedView: '가이드 보기', settings: '설정', startReading: '읽기 시작', readAgain: '다시 읽기',
    pagesOf: '{total}쪽 중 {from}–{to}쪽', insideCover: '표지 안쪽', chapterTitle: '챕터: {title}',
    transcript: '페이지 글', closeReader: '리더 닫기', readerSettings: '리더 설정',
    onePageAtATime: '한 번에 한 페이지', shareComic: '이 만화 공유', preparingDownload: '다운로드 준비 중…',
    preparing: '준비 중…', preparingPdf: 'PDF 준비 중…', startFromBeginning: '처음부터 읽기',
    continueFromPage: '{n}쪽부터 이어 읽기', linkCopied: '링크를 복사했어요', shareFailed: '공유할 수 없어요. 주소창에서 링크를 복사하세요.',
    pageLinkCopied: '페이지 링크를 복사했어요', pageLinkFailed: '페이지 링크를 복사할 수 없어요.', copyPageLink: '{n}쪽 링크 복사',
    fallbackFont: '이 기기에서는 일부 글자가 대체 글꼴로 표시돼요.', notDrawnYet: '{n}쪽은 아직 그려지지 않았어요. {shown}쪽을 보여 드려요.', notDrawnYetCover: '{n}쪽은 아직 그려지지 않았어요. 표지를 보여 드려요.',
    readingTitle: '{title} 읽는 중', openTitle: '{title} 열기', swipeToOpen: '스와이프하거나 탭하여 열기',
    nothingToRead: '아직 읽을 내용이 없어요', nothingToReadHint: '페이지가 그려지면 바로 여기에 나타나요.', readHere: '이 페이지에서 읽기',
    opening: '여는 중…', more: '더보기', report: '이 만화 신고',
    madeWith: '{name}(으)로 제작', coverOf: '{title} 표지', loadingCover: '표지 불러오는 중',
    coverUnavailable: '표지를 볼 수 없어요', byCreator: '지은이: {name}', pageCount: '{n}쪽',
    onePage: '1쪽', createdBy: '만든 사람: {name}', starring: '등장인물: {names}',
    upNext: '다음 작품', readNext: '다음 읽기', nextIssue: '다음: {label}',
    browseLibrary: '라이브러리 둘러보기', makeComicsLikeThis: '이런 만화 만들기', startComicLikeThis: '이런 만화 시작하기', useThisLook: '이 화풍 쓰기', startComicLike: '{title} 같은 만화 시작하기', useLookOf: '{title}의 화풍 쓰기', useThisDesign: '이 페이지 디자인 쓰기', useDesignOf: '{title}의 페이지 디자인 쓰기', readIn: '{name}(으)로 읽기',
    downloadPdf: 'PDF 다운로드', downloadImages: '페이지 이미지 다운로드(.zip)', downloadAll: '{n}개 언어 모두 다운로드(.zip)',
    preparingImages: '페이지 이미지 준비 중…', preparingAll: '모든 언어 준비 중…', dismiss: '닫기',
    theirPage: '원래 페이지', backToComicPage: '만화 페이지로 돌아가기',
    theirPageSheet: '원래 페이지: 이 페이지가 나온 손글씨 페이지',
    theirPageLayer: '원래 페이지: 이 페이지가 나온 손글씨 페이지. Esc 키를 누르면 만화 페이지로 돌아가요.',
    handwrittenPage: '손글씨 페이지', handwrittenPageOf: '손글씨 페이지 {n} / {total}',
    // Read to me (fn-readaloud)
    readToMe: '읽어 주기', playReading: '재생', pauseReading: '일시 정지', previousLine: '이전 대사', nextLine: '다음 대사', readingSpeed: '읽기 속도', stopReading: '읽기 중지', flagLine: '이 대사 표시하기', lineFlagged: '표시됨'
  },
  'zh-Hans': {
    pageTurnHelp: '拖动页边或使用箭头翻页。', scrollHelp: '上下滚动阅读漫画。',
    pageTurn: '翻页', singlePage: '单页', facingPages: '跨页',
    scroll: '滚动', page: '页码', spread: '双页', theEnd: '完。', previousPage: '上一页', nextPage: '下一页',
    fullScreen: '全屏', exitFullScreen: '退出全屏', language: '语言', original: '原文',
    readsRightToLeft: '从右向左阅读', untranslatedLines: '尚未翻译：{n}', translatedPercent: '已翻译 {n}%',
    close: '关闭', chooseLanguage: '选择语言', cover: '封面', pageOf: '第 {n} 页，共 {total} 页', download: '下载',
    share: '分享', guidedView: '导读模式', settings: '设置', startReading: '开始阅读', readAgain: '再读一遍',
    pagesOf: '第 {from}–{to} 页，共 {total} 页', insideCover: '封面内页', chapterTitle: '章节：{title}',
    transcript: '页面文字', closeReader: '关闭阅读器', readerSettings: '阅读设置',
    onePageAtATime: '一次一页', shareComic: '分享这部漫画', preparingDownload: '正在准备下载…',
    preparing: '正在准备…', preparingPdf: '正在准备 PDF…', startFromBeginning: '从头开始',
    continueFromPage: '从第 {n} 页继续', linkCopied: '链接已复制', shareFailed: '无法分享，请从地址栏复制链接。',
    pageLinkCopied: '页面链接已复制', pageLinkFailed: '无法复制页面链接。', copyPageLink: '复制第 {n} 页的链接',
    fallbackFont: '此设备上部分文字使用了备用字体。', notDrawnYet: '第 {n} 页尚未绘制，正在显示第 {shown} 页。', notDrawnYetCover: '第 {n} 页尚未绘制，正在显示封面。',
    readingTitle: '正在阅读《{title}》', openTitle: '打开《{title}》', swipeToOpen: '滑动或轻点即可打开',
    nothingToRead: '暂无可读内容', nothingToReadHint: '页面绘制完成后会立即显示在这里。', readHere: '在本页阅读',
    opening: '正在打开…', more: '更多', report: '举报这部漫画',
    madeWith: '使用{name}制作', coverOf: '《{title}》封面', loadingCover: '正在加载封面',
    coverUnavailable: '封面无法显示', byCreator: '作者：{name}', pageCount: '{n} 页',
    onePage: '1 页', createdBy: '作者：{name}', starring: '角色：{names}',
    upNext: '接下来', readNext: '继续阅读', nextIssue: '下一期：{label}',
    browseLibrary: '浏览书库', makeComicsLikeThis: '创作这样的漫画', startComicLikeThis: '开始一部这样的漫画', useThisLook: '使用这个画风', startComicLike: '开始一部像{title}的漫画', useLookOf: '使用{title}的画风', useThisDesign: '使用这个页面设计', useDesignOf: '使用{title}的页面设计', readIn: '用{name}阅读',
    downloadPdf: '下载 PDF', downloadImages: '下载页面图片（.zip）', downloadAll: '下载全部 {n} 种语言（.zip）',
    preparingImages: '正在准备页面图片…', preparingAll: '正在准备所有语言…', dismiss: '关闭',
    theirPage: '原稿页', backToComicPage: '返回漫画页面',
    theirPageSheet: '原稿页：这一页所依据的手写页',
    theirPageLayer: '原稿页：这一页所依据的手写页。按 Esc 返回漫画页面。',
    handwrittenPage: '手写页', handwrittenPageOf: '手写页 {n} / {total}',
    // Read to me (fn-readaloud)
    readToMe: '读给我听', playReading: '播放', pauseReading: '暂停', previousLine: '上一句', nextLine: '下一句', readingSpeed: '朗读速度', stopReading: '停止朗读', flagLine: '标记这句', lineFlagged: '已标记'
  },
  ar: {
    pageTurnHelp: 'اسحب حافة الصفحة أو استخدم الأسهم لتقليب الصفحات.', scrollHelp: 'مرّر عموديًا لقراءة القصّة المصوّرة.',
    pageTurn: 'تقليب الصفحات', singlePage: 'صفحة واحدة', facingPages: 'صفحتان متقابلتان',
    scroll: 'تمرير', page: 'صفحة', spread: 'صفحتان', theEnd: 'النهاية.', previousPage: 'الصفحة السابقة', nextPage: 'الصفحة التالية',
    fullScreen: 'ملء الشاشة', exitFullScreen: 'الخروج من ملء الشاشة', language: 'اللغة', original: 'الأصل',
    readsRightToLeft: 'تُقرأ من اليمين إلى اليسار', untranslatedLines: 'لم تُترجم بعد: {n}', translatedPercent: 'تُرجم {n}٪',
    close: 'إغلاق', chooseLanguage: 'اختر لغة', cover: 'الغلاف', pageOf: 'الصفحة {n} من {total}', download: 'تنزيل',
    share: 'مشاركة', guidedView: 'العرض الموجّه', settings: 'الإعدادات', startReading: 'ابدأ القراءة', readAgain: 'اقرأ مرة أخرى',
    pagesOf: 'الصفحات {from}–{to} من {total}', insideCover: 'داخل الغلاف', chapterTitle: 'الفصل: {title}',
    transcript: 'نص الصفحة', closeReader: 'إغلاق القارئ', readerSettings: 'إعدادات القارئ',
    onePageAtATime: 'صفحة واحدة في كل مرة', shareComic: 'مشاركة هذه القصة المصوّرة', preparingDownload: 'جارٍ تجهيز التنزيل…',
    preparing: 'جارٍ التجهيز…', preparingPdf: 'جارٍ تجهيز ملف PDF…', startFromBeginning: 'ابدأ من البداية',
    continueFromPage: 'تابع من الصفحة {n}', linkCopied: 'تم نسخ الرابط', shareFailed: 'تعذّرت المشاركة — انسخ الرابط من شريط العنوان.',
    pageLinkCopied: 'تم نسخ رابط الصفحة', pageLinkFailed: 'تعذّر نسخ رابط الصفحة.', copyPageLink: 'نسخ رابط الصفحة {n}',
    fallbackFont: 'تظهر بعض الكتابة بخطّ بديل على هذا الجهاز.', notDrawnYet: 'لم تُرسم الصفحة {n} بعد — نعرض الصفحة {shown}.', notDrawnYetCover: 'لم تُرسم الصفحة {n} بعد — نعرض الغلاف.',
    readingTitle: 'قراءة {title}', openTitle: 'افتح {title}', swipeToOpen: 'اسحب أو انقر للفتح',
    nothingToRead: 'لا شيء للقراءة بعد', nothingToReadHint: 'تظهر الصفحات هنا فور رسمها.', readHere: 'اقرأ في هذه الصفحة',
    opening: 'جارٍ الفتح…', more: 'المزيد', report: 'الإبلاغ عن هذه القصة المصوّرة',
    madeWith: 'صُنعت باستخدام {name}', coverOf: 'غلاف {title}', loadingCover: 'جارٍ تحميل الغلاف',
    coverUnavailable: 'الغلاف غير متاح', byCreator: 'تأليف {name}', pageCount: 'عدد الصفحات: {n}',
    onePage: 'صفحة واحدة', createdBy: 'من تأليف {name}', starring: 'الشخصيات: {names}',
    upNext: 'التالي', readNext: 'اقرأ التالي', nextIssue: 'التالي: {label}',
    browseLibrary: 'تصفّح المكتبة', makeComicsLikeThis: 'اصنع قصصًا مصوّرة مثل هذه', startComicLikeThis: 'ابدأ قصة مصوّرة مثل هذه', useThisLook: 'استخدم هذا الأسلوب', startComicLike: 'ابدأ قصة مصوّرة مثل {title}', useLookOf: 'استخدم أسلوب {title}', useThisDesign: 'استخدم تصميم الصفحة هذا', useDesignOf: 'استخدم تصميم صفحات {title}', readIn: 'اقرأ بلغة {name}',
    downloadPdf: 'تنزيل ملف PDF', downloadImages: 'تنزيل صور الصفحات (.zip)', downloadAll: 'تنزيل جميع اللغات الـ{n} (.zip)',
    preparingImages: 'جارٍ تجهيز صور الصفحات…', preparingAll: 'جارٍ تجهيز كل اللغات…', dismiss: 'إخفاء',
    theirPage: 'الصفحة الأصلية', backToComicPage: 'العودة إلى صفحة القصة المصوّرة',
    theirPageSheet: 'الصفحة الأصلية: الصفحة المكتوبة بخط اليد التي جاءت منها هذه الصفحة',
    theirPageLayer: 'الصفحة الأصلية: الصفحة المكتوبة بخط اليد التي جاءت منها هذه الصفحة. اضغط Escape للعودة إلى صفحة القصة المصوّرة.',
    handwrittenPage: 'الصفحة المكتوبة بخط اليد', handwrittenPageOf: 'الصفحة المكتوبة بخط اليد {n} من {total}',
    // Read to me (fn-readaloud)
    readToMe: 'اقرأ لي', playReading: 'تشغيل', pauseReading: 'إيقاف مؤقت', previousLine: 'السطر السابق', nextLine: 'السطر التالي', readingSpeed: 'سرعة القراءة', stopReading: 'إيقاف القراءة', flagLine: 'ضع علامة على هذا السطر', lineFlagged: 'تم وضع علامة'
  }
};

/** The full table for a language (English fills any gap). */
export const readerStrings = (lang: string): ReaderStrings => {
  const code = languageSpec(lang)?.code;
  return { ...EN, ...(code ? READER_STRINGS[code] : undefined) };
};

/** One string, interpolated: readerString('te', 'pageOf', { n: 2, total: 6 }) → "పేజీ 2 / 6". */
export const readerString = (lang: string, key: ReaderStringKey, vars?: Record<string, string | number>): string => {
  const raw = readerStrings(lang)[key];
  return vars ? raw.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : raw;
};

/** A reader surface's t(): one language's strings, interpolated. */
export type ReaderT = (key: ReaderStringKey, vars?: Record<string, string | number>) => string;

/** t() bound to one language (English for an unknown one). */
export const readerT = (lang: string): ReaderT => (key, vars) => readerString(lang, key, vars);

/** English t(), the default for a surface whose host passes no language. */
export const englishT: ReaderT = readerT('en');

const FULL_STOP = /[.。।۔]+$/u;

/** A sentence as a label: its own full stop dropped ("The End." → "The End", "समाप्त।" → "समाप्त"). */
export const withoutFullStop = (text: string): string => text.replace(FULL_STOP, '');

/** The language's own full stop (। for Hindi, 。 for Japanese, ۔ for Urdu), read from its "The End." line. */
export const fullStop = (lang: string): string => readerString(lang, 'theEnd').match(FULL_STOP)?.[0].slice(-1) ?? '.';

/** The stored BCP-47 tag for a lang="" attribute ('te-IN' → 'te'); an unknown tag passes through. */
export const readerLangTag = (lang: string): string => languageSpec(lang)?.code ?? lang;
