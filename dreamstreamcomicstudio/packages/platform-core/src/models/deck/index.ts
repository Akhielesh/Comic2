/**
 * `@dreamstream/platform-core/models/deck`: DeckSpec v1 (plan §5.2): the schema (`Infer` is the frozen contract type)
 * with its rect and chart refinements, `checkDeckSpec` / `migrateDeckSpec`, `applyDeckOps` with exact inverses, and
 * `overlapCheck` / `deckOverlaps` (export is refused while content elements overlap).
 */
export type {
  ChartSeries,
  ChartType,
  DeckAddSlideOp,
  DeckChart,
  DeckElement,
  DeckElementKind,
  DeckImage,
  DeckLayer,
  DeckMoveSlideOp,
  DeckOp,
  DeckOpName,
  DeckOpResult,
  DeckParagraph,
  DeckRect,
  DeckRemoveSlideOp,
  DeckSetThemeOp,
  DeckShape,
  DeckSize,
  DeckSpec,
  DeckTable,
  DeckText,
  DeckTheme,
  DeckUpdateSlideOp,
  OverlapPair,
  ShapeType,
  Slide,
  SlideLayout,
  TextRole,
} from '../../contract/deck.js';
export { DECK_LIMITS } from '../../contract/deck.js';
export type { ApplyOptions, InverseMeta } from '../common.js';
export { MODEL_OPS_MAX } from '../common.js';
export {
  DECK_RECT_EPSILON,
  DeckElementSchema,
  DeckOpSchema,
  DeckSpecSchema,
  DeckThemeSchema,
  SlideSchema,
  checkDeckOp,
  checkDeckSpec,
  checkSlide,
  migrateDeckSpec,
  refineDeckOp,
  refineDeckSpec,
  refineSlide,
} from './schema.js';
export type { SlideOverlaps } from './ops.js';
export { DECK_OVERLAP_EPSILON, applyDeckOps, deckOverlaps, invertDeckOp, invertDeckOps, overlapCheck } from './ops.js';

// ── Stories: what a deck says, laid out by code ──────────────────────────────────────────────────────────────────
export type {
  DeckStory,
  SlideKind,
  StoryChart,
  StoryFigure,
  StoryInput,
  StoryInto,
  StoryPicture,
  StoryPoint,
  StoryQuote,
  StorySide,
  StorySlide,
  StorySlideInput,
  StorySource,
  StoryStep,
  StoryTable,
} from './story.js';
export { SLIDE_KINDS, STORY_LIMITS, StoryInputSchema, StorySlideInputSchema, checkStoryInput, kindOf, refineStoryInput, slideInWords } from './story.js';
export type { Ink, Look, LookId, Motif, Paper } from './looks.js';
export { LOOKS, LOOK_IDS, isLookId, lookFor, mixInk } from './looks.js';
export type { FaceId, TextStyle } from './measure.js';
export { FACE_NAMES, faceRise, readsRtl, textWidth, weightOf, wrapText } from './measure.js';
export type { Box, DeckScenes, NumberShape, Scene, SceneCell, SceneChart, SceneItem, SceneLayer, SceneOverlap, ScenePicture, SceneShape, SceneTable, SceneText } from './scene.js';
export { sceneOverlaps } from './scene.js';
export type { ChartMark } from './chart.js';
export { axisDecimals, axisOf, chartMarks, numberFormatCode, numberShape, writeNumber } from './chart.js';
export type { LayoutWords } from './layout.js';
export { SLIDE_WIDTH, layoutStory, slideHeight } from './layout.js';
export { storyFromDeck } from './fromDeck.js';
export { copySlide, editSlide, freshId, hideSlide, moveSlide, placeSlides, readField, removeSlide, writeField } from './edit.js';
