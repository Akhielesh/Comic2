import React, { Suspense, createContext, lazy, useCallback, useContext, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { REFRESHABLE_TOOLS } from '../../../apiTypes';
import { LiveDataContext, type LiveDataApi } from './kit';
import type { ChatArtifact, ImageResultsArtifact, WeatherArtifact, VideoResultsArtifact, MapArtifact, NewsResultsArtifact, StockQuoteArtifact, SwarmTraceArtifact, PlacesResultsArtifact, ChartArtifact, MetricBoardArtifact, DataTableArtifact, HeatmapArtifact, FinanceTerminalArtifact, RecipeCardArtifact, RecipeRunArtifact, ResearchReportArtifact, QuizArtifact, DocumentArtifact, FlashcardsArtifact, SqlExerciseArtifact, ResourceBundleArtifact, FilesArtifact, CodeExerciseArtifact, GenerativeUIArtifact, LearningPathArtifact, ItineraryArtifact, StockComparisonArtifact, ReactComponentArtifact, LegacyCodeStudioArtifact } from '../../../apiTypes';
import type { DashboardArtifact, LiveBoardArtifact, TickerTapeArtifact, MarketSentimentArtifact, YieldCurveArtifact, PortfolioArtifact, WhatsChangedArtifact, BoardingPassArtifact, CurrencyConverterArtifact, WorldClocksArtifact, PackingListArtifact, TripCountdownArtifact, GoalTrackerArtifact, CodeReviewArtifact, LiveMonitorArtifact } from '../../../apiTypes';
import type { MacroTilesArtifact, EconCalendarArtifact, CookAlongArtifact, EarningsCalendarArtifact, CentralBankWatchArtifact, CompanyFilingsArtifact, LaunchScheduleArtifact, SportsBoardArtifact, ScreenTitleArtifact, DepartureBoardArtifact, PnlCalendarArtifact, DebtClockArtifact, FlightStatusArtifact, TripBudgetArtifact, LocalCheatsheetArtifact, LoyaltyWalletArtifact, WidgetStackArtifact, DirectionsArtifact } from '../../../apiTypes';
import { ArtifactBoundary } from './ArtifactBoundary';
import { WidgetFrame } from './WidgetFrame';
import { widgetInstanceKey, widgetTitle } from './kit/widgetPrefs';
import { WidgetGallery } from './WidgetGallery';
import { WeatherStation } from './WeatherStation';
import { VideoResults } from './VideoResults';
import { ImageResults } from './ImageResults';
import { IMAGE_RESULTS, imageSnapshot } from './imageResults.model';
import { MapArtifactCard } from './MapArtifactCard';
import { DirectionsCard } from './DirectionsCard';
import { NewsDigest } from './NewsDigest';
import { MarketCard } from './MarketCard';
import { ComparisonChart } from './ComparisonChart';
import { LiveComponentCard } from './LiveComponentCard';
import { LegacyCodeStudioCard } from './LegacyCodeStudioCard';
import { SwarmTraceCard } from './SwarmTraceCard';
import { AgentActivityCard } from './AgentActivityCard';
import { PlacesResults } from './PlacesResults';
import { ChartCard } from './ChartCard';
import { MetricBoard } from './MetricBoard';
import { DataTableCard } from './DataTableCard';
import { HeatmapCard } from './HeatmapCard';
import { FinanceTerminal } from './FinanceTerminal';
import { RecipeCard } from './RecipeCard';
import { RecipeRunCard } from './RecipeRunCard';
import { ResearchReport } from './ResearchReport';
import { Quiz } from './Quiz';
import { DocumentCard } from './DocumentCard';
import { Flashcards } from './Flashcards';
import { SqlPlayground } from './SqlPlayground';
import { ResourceBundle } from './ResourceBundle';
import { FilesCard } from './FilesCard';
import { CodePlayground } from './CodePlayground';
import { GenerativeUICard } from './GenerativeUICard';
import { DashboardCard } from './DashboardCard';
import { LiveBoardCard } from './LiveBoardCard';
import { LearningPathCard } from './LearningPathCard';
import { ItineraryCard } from './ItineraryCard';
import { TickerTape } from './TickerTape';
import { MarketSentiment } from './MarketSentiment';
import { YieldCurveCard } from './YieldCurveCard';
import { PortfolioCard } from './PortfolioCard';
import { WhatsChangedCard } from './WhatsChangedCard';
import { BoardingPass } from './BoardingPass';
import { CurrencyConverter } from './CurrencyConverter';
import { WorldClocks } from './WorldClocks';
import { PackingListCard } from './PackingListCard';
import { TripCountdown } from './TripCountdown';
import { GoalTracker } from './GoalTracker';
import { CodeReviewCard } from './CodeReviewCard';
import { LiveMonitorCard } from './LiveMonitorCard';
import { MacroTiles } from './MacroTiles';
import { EconCalendar } from './EconCalendar';
import { EarningsCountdown } from './EarningsCountdown';
import { CentralBankWatch } from './CentralBankWatch';
import { CompanyFilingsCard } from './CompanyFilingsCard';
import { LaunchScheduleCard } from './LaunchScheduleCard';
import { SportsBoardCard } from './SportsBoardCard';
import { ScreenTitleCard } from './ScreenTitleCard';
import { DepartureBoardCard } from './DepartureBoardCard';
import { PnlCalendar } from './PnlCalendar';
import { DebtClock } from './DebtClock';
import { FlightStatus } from './FlightStatus';
import { FlightResults } from './FlightResults';
import { TripBudget } from './TripBudget';
import { LocalCheatsheet } from './LocalCheatsheet';
import { LoyaltyWallet } from './LoyaltyWallet';
import { WidgetStack } from './WidgetStack';
import { ClarifyCard, clarifySettled } from './ClarifyCard';
import { NextRoutesCard } from './NextRoutesCard';
import { GameCard } from './GameCard';
import { EmailTerminal } from './EmailTerminal';
import { EmailCompose } from './EmailCompose';
import { CalendarAgenda } from './CalendarAgenda';
import { CalendarEventDraft, calendarDraftSettled } from './CalendarEventDraft';
import { EmailDraftCard } from './EmailDraftCard';
import { ComicIdeaCard } from './ComicIdeaCard';
import { ComicStatusCard } from './ComicStatusCard';
import { Design3DCard } from './Design3DCard';
import type { ComicIdeaArtifact, ComicStatusArtifact, Design3DArtifact } from '../../../apiTypes';
import type { ClarifyArtifact, NextRoutesArtifact, GameArtifact, EmailInboxArtifact, EmailComposeArtifact, AgentActivityArtifact, CalendarAgendaArtifact, CalendarEventDraftArtifact, FlightResultsArtifact } from '../../../apiTypes';
import type { EmailDraftArtifact, DeckDraftArtifact, TripBoardArtifact, BookFinderArtifact, EvidenceBoardArtifact, ReadingShelfArtifact, ProductFinderArtifact, RecallWatchArtifact, MedicineLeafletArtifact } from '../../../apiTypes';
import type { CarChooserArtifact } from '../../../apiTypes';
import type { GameDealsArtifact, RentOrBuyArtifact } from '../../../apiTypes';
import type { SkyTonightArtifact } from '../../../apiTypes';
import type { ChatArtifactState } from '../../../services/chatStorage';
import { artifactWriteKey, isArtifactWriteInFlight, subscribeChatStreams } from '../../../services/chatStreams';
import { drawnCards } from '../../../services/chatDesign3d';
import { cardIdentity, outcomeOfCard, type OutcomeSource } from './cardOutcomes';

// Loaded with the first trip: a whole board with its map and charts is not part of every conversation.
const TripBoardCard = lazy(() => import('../trip/TripBoardCard'));
// A deck brings the slide layouts and the show with it.
const DeckDraftCard = lazy(() => import('./DeckDraftCard').then((m) => ({ default: m.DeckDraftCard })));
const CookAlongCard = lazy(() => import('./CookAlongCard').then((m) => ({ default: m.CookAlongCard })));
// Books and the shelf load with the first of them.
const BookFinderCard = lazy(() => import('./BookFinderCard').then((m) => ({ default: m.BookFinderCard })));
const ProductFinderCard = lazy(() => import('./ProductFinderCard').then((m) => ({ default: m.ProductFinderCard })));
const RecallWatchCard = lazy(() => import('./RecallWatchCard').then((m) => ({ default: m.RecallWatchCard })));
const CarChooserCard = lazy(() => import('./CarChooserCard').then((m) => ({ default: m.CarChooserCard })));
const RentOrBuyCard = lazy(() => import('./RentOrBuyCard').then((m) => ({ default: m.RentOrBuyCard })));
const GameDealsCard = lazy(() => import('./GameDealsCard').then((m) => ({ default: m.GameDealsCard })));
const EvidenceBoardCard = lazy(() => import('./EvidenceBoardCard').then((m) => ({ default: m.EvidenceBoardCard })));
const MedicineLeafletCard = lazy(() => import('./MedicineLeafletCard').then((m) => ({ default: m.MedicineLeafletCard })));
const SkyTonightCard = lazy(() => import('./SkyTonightCard').then((m) => ({ default: m.SkyTonightCard })));
const ReadingShelfCard = lazy(() => import('./ReadingShelfCard').then((m) => ({ default: m.ReadingShelfCard })));

// --- The turn an artifact sits on (CHAT-0, settle §6) ----------------------------------------------
//
// Most artifacts are content and never settle (quiz, flashcards, charts, games). The few that ACT for
// the user — a calendar write, the clarifying questions — must know their turn: whether the
// conversation has moved on (lead decision D3: a passed card keeps no controls and collapses to one
// line), and what already happened (a calendar event added, answers sent), so a reload, a remounted
// view or another device never offers the action again.

/** What an acting artifact knows about its turn. Absent outside a chat (the Gallery, recipes). */
export interface ArtifactTurn {
  /** A later user message exists: the conversation moved on. */
  passed: boolean;
  /** This chat is generating an answer right now. */
  busy: boolean;
  /** This artifact's recorded outcome on its turn. */
  state?: ChatArtifactState;
  /** A write for this artifact is in flight (possibly started by a view that has since unmounted). */
  writing: boolean;
  /** Record (or clear, with null) this artifact's outcome on its turn — saved even after the view unmounts. */
  settle: (state: ChatArtifactState | null) => void;
  /** This artifact's key in the in-flight write registry (services/chatStreams). */
  writeKey: string;
  /** A calendar list: each listed event's own key there, the one a card that proposes only that event uses. */
  rowKeys?: string[];
}

/** One assistant turn, as AIChatPlatform describes it to its artifacts. */
export interface ArtifactTurnRef extends OutcomeSource {
  sessionId: string;
  turnId: string;
  passed: boolean;
  busy: boolean;
  settle: (key: string, state: ChatArtifactState | null) => void;
}

/**
 * Provided by the chat view: the turn a list of artifacts belongs to, looked up by the very array the
 * stored turn holds (ChatMessageView renders `turn.artifacts` as is), so no message component has to
 * thread a turn id through.
 */
export interface ArtifactTurnsValue {
  turnFor: (artifacts: ChatArtifact[]) => ArtifactTurnRef | null;
}

export const ArtifactTurnsContext = createContext<ArtifactTurnsValue | null>(null);

/** Artifact types that act for the user, with when each one has settled. */
const ACTING_TYPES: Record<string, (data: unknown, turn: ArtifactTurn) => boolean> = {
  calendar_event_draft: (d, turn) => calendarDraftSettled(d as CalendarEventDraftArtifact, turn),
  clarify: (d, turn) => clarifySettled(d as ClarifyArtifact, turn)
};

/** The artifact types that wait on the person (the alert core's chat_question / chat_confirm, services/alerts/chatAlerts.ts). */
export const ACTING_ARTIFACT_TYPES: readonly string[] = Object.freeze(Object.keys(ACTING_TYPES));

/** These act on arrival and wait on nobody, but keep their outcome on the turn too. */
const TOLD_TYPES = new Set(['live_board', 'next_routes']);
/** These fill up while the answer is written, so they need to know when it has ended. */
const LIVE_TYPES = new Set(['trip_board']);

/** Everything a card may be waiting on: its own write, or one of its events that another card is adding. */
const keysOf = (turn: ArtifactTurn): string[] => [turn.writeKey, ...(turn.rowKeys ?? [])];

/** The ArtifactTurn of artifact `index` of a turn's cards (for the cards that act). */
export const artifactTurnOf = (ref: ArtifactTurnRef, artifacts: readonly ChatArtifact[], index: number, writing?: boolean): ArtifactTurn => {
  const { key, state, of, events } = outcomeOfCard(ref, artifacts, index, ref.busy);
  // By what the card does, so a write that is still running is known wherever the card has moved to.
  const writeKey = artifactWriteKey(ref.sessionId, ref.turnId, of ?? key);
  const turn: ArtifactTurn = {
    passed: ref.passed,
    busy: ref.busy,
    state,
    writing: false,
    settle: (next) => ref.settle(key, next && of ? { ...next, of, ...(events ? { result: { ...next.result, events } } : {}) } : next),
    writeKey,
    ...(events ? { rowKeys: events.map((event) => artifactWriteKey(ref.sessionId, ref.turnId, event)) } : {})
  };
  return { ...turn, writing: writing ?? keysOf(turn).some(isArtifactWriteInFlight) };
};

/** An answer's cards without those the person already settled while it was still arriving (the alert asks for nothing twice). */
export const withoutSettledCards = (ref: ArtifactTurnRef, artifacts: ChatArtifact[]): ChatArtifact[] =>
  artifacts.filter((a, i) => !ACTING_TYPES[a.type]?.(a.data, artifactTurnOf(ref, artifacts, i)));

// Renderer registry for typed rich-output artifacts. Adding a new rich component is
// a single entry here — the chat loop and storage never change.
//
// CONVENTION (enforced by gallery.coverage.test.ts): every artifact type registered
// here MUST also have a live demo in ComponentGallery.tsx. If you add a renderer
// without a gallery demo, the coverage test fails. See ComponentGallery for the
// other half of the contract.
const ARTIFACT_RENDERERS: Record<string, (data: unknown, key: number, turn?: ArtifactTurn) => React.ReactNode> = {
  weather: (d, k) => <WeatherStation key={k} data={d as WeatherArtifact} />,
  video_results: (d, k) => <VideoResults key={k} data={d as VideoResultsArtifact} />,
  image_results: (d, k) => <ImageResults key={k} data={d as ImageResultsArtifact} />,
  map: (d, k) => <MapArtifactCard key={k} data={d as MapArtifact} />,
  directions: (d, k) => <DirectionsCard key={k} data={d as DirectionsArtifact} />,
  news_results: (d, k) => <NewsDigest key={k} data={d as NewsResultsArtifact} />,
  places_results: (d, k) => <PlacesResults key={k} data={d as PlacesResultsArtifact} />,
  stock_quote: (d, k) => <MarketCard key={k} data={d as StockQuoteArtifact} />,
  stock_comparison: (d, k) => <ComparisonChart key={k} data={d as StockComparisonArtifact} />,
  react_component: (d, k) => <LiveComponentCard key={k} data={d as ReactComponentArtifact} />,
  // Retired with Code Studio (ADR 0005): old chats keep their apps, read-only.
  code_studio: (d, k) => <LegacyCodeStudioCard key={k} data={d as LegacyCodeStudioArtifact} />,
  swarm_trace: (d, k) => <SwarmTraceCard key={k} data={d as SwarmTraceArtifact} />,
  agent_activity: (d, k) => <AgentActivityCard key={k} data={d as AgentActivityArtifact} />,
  chart: (d, k) => <ChartCard key={k} data={d as ChartArtifact} />,
  metric_board: (d, k) => <MetricBoard key={k} data={d as MetricBoardArtifact} />,
  data_table: (d, k) => <DataTableCard key={k} data={d as DataTableArtifact} />,
  market_heatmap: (d, k) => <HeatmapCard key={k} data={d as HeatmapArtifact} />,
  finance_terminal: (d, k) => <FinanceTerminal key={k} data={d as FinanceTerminalArtifact} />,
  recipe_card: (d, k) => <RecipeCard key={k} data={d as RecipeCardArtifact} />,
  recipe_run: (d, k) => <RecipeRunCard key={k} data={d as RecipeRunArtifact} />,
  research_report: (d, k) => <ResearchReport key={k} data={d as ResearchReportArtifact} />,
  quiz: (d, k) => <Quiz key={k} data={d as QuizArtifact} />,
  document: (d, k) => <DocumentCard key={k} data={d as DocumentArtifact} />,
  flashcards: (d, k) => <Flashcards key={k} data={d as FlashcardsArtifact} />,
  sql_exercise: (d, k) => <SqlPlayground key={k} data={d as SqlExerciseArtifact} />,
  resource_bundle: (d, k) => <ResourceBundle key={k} data={d as ResourceBundleArtifact} />,
  // What a script made, to keep (server: ai/tools/runPython.ts). The bytes are in the artifact.
  files: (d, k) => <FilesCard key={k} data={d as FilesArtifact} />,
  code_exercise: (d, k) => <CodePlayground key={k} data={d as CodeExerciseArtifact} />,
  generative_ui: (d, k) => <GenerativeUICard key={k} data={d as GenerativeUIArtifact} />,
  dashboard: (d, k) => <DashboardCard key={k} data={d as DashboardArtifact} />,
  // An AI-pinned live board: saved to Dashboards on arrival, the card is its receipt (Open / Undo).
  live_board: (d, k, turn) => <LiveBoardCard key={k} data={d as LiveBoardArtifact} turn={turn} />,
  learning_path: (d, k) => <LearningPathCard key={k} data={d as LearningPathArtifact} />,
  itinerary: (d, k) => <ItineraryCard key={k} data={d as ItineraryArtifact} />,
  ticker_tape: (d, k) => <TickerTape key={k} data={d as TickerTapeArtifact} />,
  market_sentiment: (d, k) => <MarketSentiment key={k} data={d as MarketSentimentArtifact} />,
  yield_curve: (d, k) => <YieldCurveCard key={k} data={d as YieldCurveArtifact} />,
  portfolio: (d, k) => <PortfolioCard key={k} data={d as PortfolioArtifact} />,
  whats_changed: (d, k) => <WhatsChangedCard key={k} data={d as WhatsChangedArtifact} />,
  boarding_pass: (d, k) => <BoardingPass key={k} data={d as BoardingPassArtifact} />,
  currency_converter: (d, k) => <CurrencyConverter key={k} data={d as CurrencyConverterArtifact} />,
  world_clocks: (d, k) => <WorldClocks key={k} data={d as WorldClocksArtifact} />,
  packing_list: (d, k) => <PackingListCard key={k} data={d as PackingListArtifact} />,
  trip_countdown: (d, k) => <TripCountdown key={k} data={d as TripCountdownArtifact} />,
  goal_tracker: (d, k) => <GoalTracker key={k} data={d as GoalTrackerArtifact} />,
  code_review: (d, k) => <CodeReviewCard key={k} data={d as CodeReviewArtifact} />,
  live_monitor: (d, k) => <LiveMonitorCard key={k} data={d as LiveMonitorArtifact} renderEmbedded={renderArtifactNode} />,
  macro_tiles: (d, k) => <MacroTiles key={k} data={d as MacroTilesArtifact} />,
  econ_calendar: (d, k) => <EconCalendar key={k} data={d as EconCalendarArtifact} />,
  earnings_calendar: (d, k) => <EarningsCountdown key={k} data={d as EarningsCalendarArtifact} />,
  central_bank_watch: (d, k) => <CentralBankWatch key={k} data={d as CentralBankWatchArtifact} />,
  company_filings: (d, k) => <CompanyFilingsCard key={k} data={d as CompanyFilingsArtifact} />,
  launch_schedule: (d, k) => <LaunchScheduleCard key={k} data={d as LaunchScheduleArtifact} />,
  sports_board: (d, k) => <SportsBoardCard key={k} data={d as SportsBoardArtifact} />,
  screen_title: (d, k) => <ScreenTitleCard key={k} data={d as ScreenTitleArtifact} />,
  departure_board: (d, k) => <DepartureBoardCard key={k} data={d as DepartureBoardArtifact} />,
  book_finder: (d, k) => <Suspense key={k} fallback={<div aria-busy="true" className="min-h-56" />}><BookFinderCard data={d as BookFinderArtifact} /></Suspense>,
  reading_shelf: (d, k) => <Suspense key={k} fallback={<div aria-busy="true" className="min-h-56" />}><ReadingShelfCard data={d as ReadingShelfArtifact} /></Suspense>,
  product_finder: (d, k) => <Suspense key={k} fallback={<div aria-busy="true" className="min-h-56" />}><ProductFinderCard data={d as ProductFinderArtifact} /></Suspense>,
  evidence_board: (d, k) => <Suspense key={k} fallback={<div aria-busy="true" className="min-h-56" />}><EvidenceBoardCard data={d as EvidenceBoardArtifact} /></Suspense>,
  recall_watch: (d, k) => <Suspense key={k} fallback={<div aria-busy="true" className="min-h-56" />}><RecallWatchCard data={d as RecallWatchArtifact} /></Suspense>,
  car_chooser: (d, k) => <Suspense key={k} fallback={<div aria-busy="true" className="min-h-56" />}><CarChooserCard data={d as CarChooserArtifact} /></Suspense>,
  rent_or_buy: (d, k) => <Suspense key={k} fallback={<div aria-busy="true" className="min-h-56" />}><RentOrBuyCard data={d as RentOrBuyArtifact} /></Suspense>,
  game_deals: (d, k) => <Suspense key={k} fallback={<div aria-busy="true" className="min-h-56" />}><GameDealsCard data={d as GameDealsArtifact} /></Suspense>,
  medicine_leaflet: (d, k) => <Suspense key={k} fallback={<div aria-busy="true" className="min-h-56" />}><MedicineLeafletCard data={d as MedicineLeafletArtifact} /></Suspense>,
  sky_tonight: (d, k) => <Suspense key={k} fallback={<div aria-busy="true" className="min-h-56" />}><SkyTonightCard data={d as SkyTonightArtifact} /></Suspense>,
  pnl_calendar: (d, k) => <PnlCalendar key={k} data={d as PnlCalendarArtifact} />,
  debt_clock: (d, k) => <DebtClock key={k} data={d as DebtClockArtifact} />,
  flight_status: (d, k) => <FlightStatus key={k} data={d as FlightStatusArtifact} />,
  flight_results: (d, k) => <FlightResults key={k} data={d as FlightResultsArtifact} />,
  trip_budget: (d, k) => <TripBudget key={k} data={d as TripBudgetArtifact} />,
  // Its room is kept while the code loads, so the words under it do not jump.
  trip_board: (d, k, turn) => <Suspense key={k} fallback={<div aria-busy="true" className="min-h-80" />}><TripBoardCard data={d as TripBoardArtifact} live={turn ? turn.busy && !turn.passed : undefined} /></Suspense>,
  cook_along: (d, k) => <Suspense key={k} fallback={<div aria-busy="true" className="min-h-40" />}><CookAlongCard data={d as CookAlongArtifact} /></Suspense>,
  local_cheatsheet: (d, k) => <LocalCheatsheet key={k} data={d as LocalCheatsheetArtifact} />,
  loyalty_wallet: (d, k) => <LoyaltyWallet key={k} data={d as LoyaltyWalletArtifact} />,
  widget_stack: (d, k) => <WidgetStack key={k} data={d as WidgetStackArtifact} renderEmbedded={renderArtifactNode} />,
  clarify: (d, k, turn) => <ClarifyCard key={k} data={d as ClarifyArtifact} turn={turn} />,
  next_routes: (d, k, turn) => <NextRoutesCard key={k} data={d as NextRoutesArtifact} turn={turn} renderEmbedded={renderArtifactNode} />,
  game: (d, k) => <GameCard key={k} data={d as GameArtifact} />,
  email_inbox: (d, k) => <EmailTerminal key={k} data={d as EmailInboxArtifact} />,
  email_unread: (d, k) => <EmailTerminal key={k} data={d as EmailInboxArtifact} />,
  email_compose: (d, k) => <EmailCompose key={k} data={d as EmailComposeArtifact} />,
  calendar_agenda: (d, k) => <CalendarAgenda key={k} data={d as CalendarAgendaArtifact} />,
  calendar_event_draft: (d, k, turn) => <CalendarEventDraft key={k} data={d as CalendarEventDraftArtifact} turn={turn} />,
  // Shared-platform drafts (server: ai/tools/platformTools.ts): agents draft, people send or download.
  email_draft: (d, k) => <EmailDraftCard key={k} data={d as EmailDraftArtifact} />,
  deck_draft: (d, k) => <Suspense key={k} fallback={<div aria-busy="true" className="min-h-56" />}><DeckDraftCard data={d as DeckDraftArtifact} /></Suspense>,
  // Chat and Comic Studio as one (dr-chatlink; server: ai/tools/comicLink.ts): free cards that only open Comic Studio.
  comic_idea: (d, k) => <ComicIdeaCard key={k} data={d as ComicIdeaArtifact} />,
  comic_status: (d, k) => <ComicStatusCard key={k} data={d as ComicStatusArtifact} />,
  // An object as named parts, turned and pulled apart in 3D (server: ai/tools/design3d.ts; shared/design3d). The card
  // loads its viewer when it is shown, so this import carries no 3D code.
  design_3d: (d, k) => <Design3DCard key={k} data={d as Design3DArtifact} />
};

/** Render an artifact's bare card via the registry (no frame/boundary). Used by the
 * live monitor to draw its embedded widget and by the gallery — exported here so
 * both share one lookup without creating an import cycle. */
export const renderArtifactNode = (artifact: ChatArtifact): React.ReactNode =>
  ARTIFACT_RENDERERS[artifact.type]?.(artifact.data, 0) ?? null;

/** Every artifact type the renderer can display. Cross-checked against the gallery. */
export const ARTIFACT_TYPES: string[] = Object.keys(ARTIFACT_RENDERERS);

// Cards that implement a bespoke compact ("glance") layout via useDensity(). Cards
// not listed here still get a working compact mode — the WidgetFrame clamps them to
// a short faded preview. Keep this in sync when a card learns a real compact layout.
export const DENSITY_AWARE_TYPES = new Set([
  'weather',
  'stock_quote',
  'stock_comparison',
  'news_results',
  'chart',
  'metric_board',
  'data_table',
  'market_heatmap',
  'finance_terminal',
  'places_results',
  'video_results',
  'image_results',
  'research_report',
  'swarm_trace',
  'agent_activity',
  'flashcards',
  'document',
  'files',
  'map',
  'directions',
  'learning_path',
  'itinerary',
  'ticker_tape',
  'market_sentiment',
  'yield_curve',
  'portfolio',
  'whats_changed',
  'boarding_pass',
  'currency_converter',
  'world_clocks',
  'packing_list',
  'cook_along',
  'trip_countdown',
  'goal_tracker',
  'code_review',
  'live_monitor',
  'next_routes',
  'macro_tiles',
  'econ_calendar',
  'earnings_calendar',
  'central_bank_watch',
  'company_filings',
  'launch_schedule',
  'sports_board',
  'screen_title',
  'departure_board',
  'book_finder',
  'reading_shelf',
  'product_finder',
  'recall_watch',
  'evidence_board',
  'car_chooser',
  'rent_or_buy',
  'game_deals',
  'medicine_leaflet',
  'sky_tonight',
  'pnl_calendar',
  'debt_clock',
  'flight_status',
  'flight_results',
  'trip_budget',
  'trip_board',
  'local_cheatsheet',
  'loyalty_wallet',
  'widget_stack',
  'react_component',
  'dashboard',
  'generative_ui',
  'live_board',
  'resource_bundle',
  'code_studio',
  'game',
  'email_inbox',
  'email_unread',
  'email_compose',
  'calendar_agenda',
  'calendar_event_draft',
  'email_draft',
  'deck_draft',
  'comic_idea',
  'comic_status',
  'quiz',
  'code_exercise',
  'sql_exercise',
  'recipe_card',
  'recipe_run',
  'clarify',
  'design_3d'
]);

/** True when two artifacts say the same thing: a synced or restored chat hands over equal copies. */
const sameArtifact = (a: ChatArtifact, b: ChatArtifact): boolean => {
  if (a === b) return true;
  if (a.type !== b.type) return false;
  try {
    return JSON.stringify(a) === JSON.stringify(b);
  } catch {
    return false;
  }
};

/**
 * Cards that report work in progress: the server sends them again and again while an answer runs, so they must take
 * the new data in place. Any other card whose incoming data really changes is another card (another answer version), and
 * starts clean instead of keeping the ticks, tabs and answers someone left on the old one.
 */
const PROGRESS_TYPES = new Set(['agent_activity', 'swarm_trace', 'trip_board']);

/** What a refresh changed, on top of the artifact the answer holds. */
interface FreshCopy {
  artifact: ChatArtifact;
  asOf?: string;
  /** What was on the card before a step to other data (a related ticker), newest last. */
  trail: { artifact: ChatArtifact; asOf?: string }[];
}

// Shows one artifact and its refreshes. When the server stamped an `origin` (the tool call that produced it) and
// that tool is refresh-whitelisted, the widget gets a live-refresh control (WidgetFrame) and cards can re-query with
// patched args (e.g. news topic chips) via useLiveData(), with no model round-trip.
//
// The incoming artifact is always the truth: a running answer updates it, a finished answer or another answer version
// replaces it. A refresh is only a layer over the artifact it was started for, so when the artifact changes the layer
// goes, and a result or an error that arrives late for the old one is ignored (the epoch).
const LiveArtifact: React.FC<{ artifact: ChatArtifact; turn?: ArtifactTurn }> = ({ artifact, turn }) => {
  const [source, setSource] = useState(artifact);
  const [epoch, setEpoch] = useState(0);
  const [freshCopy, setFresh] = useState<(FreshCopy & { epoch: number }) | null>(null);
  const [running, setRunning] = useState<{ epoch: number; id: number; patch?: Record<string, unknown> } | null>(null);
  const [failure, setFailure] = useState<{ epoch: number; message: string; patch?: Record<string, unknown> } | null>(null);
  const lastId = useRef(0);

  let now = epoch;
  if (source !== artifact) {
    setSource(artifact);
    if (!sameArtifact(source, artifact)) {
      now = epoch + 1;
      setEpoch(now);
    }
  }
  const fresh = freshCopy?.epoch === now ? freshCopy : null;
  const current = fresh?.artifact ?? artifact;
  const asOf = fresh?.asOf;
  const refreshing = running?.epoch === now;
  const failed = failure?.epoch === now ? failure : null;
  const origin = current.origin ?? artifact.origin;
  const canRefresh = !!origin && (REFRESHABLE_TOOLS as readonly string[]).includes(origin.tool);
  const trail = fresh?.trail;

  const refresh = useCallback(
    async (argsPatch?: Record<string, unknown>) => {
      if (!origin) return;
      const id = ++lastId.current;
      setRunning({ epoch: now, id, patch: argsPatch });
      setFailure(null);
      try {
        const { refreshArtifact } = await import('../../../services/chatApi');
        const result = await refreshArtifact(origin.tool, { ...origin.args, ...(argsPatch ?? {}) });
        // A newer refresh of the same card was started meanwhile: that one decides.
        if (lastId.current !== id) return;
        const next = result.artifacts.find((a) => a.type === current.type) ?? result.artifacts[0];
        if (!next) throw new Error('The refresh came back empty.');
        const step = argsPatch && Object.keys(argsPatch).length > 0;
        const kept = trail ?? [];
        setFresh({ epoch: now, artifact: next, asOf: result.asOf, trail: step ? [...kept, { artifact: current, asOf }].slice(-8) : kept });
      } catch (err) {
        if (lastId.current === id) setFailure({ epoch: now, message: (err as Error)?.message || 'The refresh did not go through.', patch: argsPatch });
      } finally {
        setRunning((r) => (r?.id === id ? null : r));
      }
    },
    [origin, current, now, trail, asOf]
  );

  const back = useCallback(() => {
    const last = trail?.[trail.length - 1];
    if (!last) return;
    // Whatever is still on its way belongs to the step being undone.
    lastId.current += 1;
    setRunning(null);
    setFailure(null);
    setFresh({ epoch: now, artifact: last.artifact, asOf: last.asOf, trail: trail.slice(0, -1) });
  }, [trail, now]);

  const runningPatch = refreshing ? running?.patch : undefined;
  const failedMessage = failed?.message;
  const failedPatch = failed?.patch;
  const live = useMemo<LiveDataApi>(
    () => ({
      canRefresh,
      refreshing,
      patch: runningPatch,
      asOf,
      refresh,
      error: failedMessage,
      retry: () => refresh(failedPatch),
      back: trail && trail.length > 0 ? back : undefined
    }),
    [canRefresh, refreshing, runningPatch, asOf, refresh, failedMessage, failedPatch, back, trail]
  );

  const node = ARTIFACT_RENDERERS[current.type]?.(current.data, 0, turn) ?? null;
  if (node === null) return null;
  // A board is kept in the browser's small storage, so a card of files (megabytes of them) is not offered for one; and
  // the ways to finish one answer mean nothing away from it.
  const keepable = current.type !== 'files' && current.type !== 'next_routes';
  // The AI can pre-pick a glance card by emitting `density: 'compact'` in the data.
  const hint = (current.data as { density?: string } | null | undefined)?.density;
  return (
    <LiveDataContext.Provider value={live}>
      <WidgetFrame
        key={PROGRESS_TYPES.has(artifact.type) ? 'progress' : now}
        type={current.type}
        densityHint={hint === 'compact' || hint === 'detailed' ? hint : undefined}
        densityAware={DENSITY_AWARE_TYPES.has(current.type)}
        origin={canRefresh ? origin : undefined}
        snapshot={canRefresh || !keepable ? undefined : current.type === IMAGE_RESULTS ? imageSnapshot(current.data) : { type: current.type, data: current.data }}
        instanceKey={widgetInstanceKey(artifact)}
        title={widgetTitle(current)}
      >
        {node}
      </WidgetFrame>
    </LiveDataContext.Provider>
  );
};

/**
 * A card's place in its answer: the type and the index. Keyed by both, so a running step card that is replaced by the
 * finished card (another type at the same index) starts fresh, and the same type keeps its place and follows its data.
 * A card that acts is keyed by what it does instead: one that moves down keeps the answers being typed into it.
 */
const artifactKeys = (artifacts: readonly ChatArtifact[]): string[] => {
  const seen = new Map<string, number>();
  return artifacts.map((artifact, index) => {
    const of = cardIdentity(artifact);
    if (!of) return `${artifact.type}:${index}`;
    const again = seen.get(of) ?? 0;
    seen.set(of, again + 1);
    return again ? `${of}:${again}` : of;
  });
};

const renderArtifact = (artifact: ChatArtifact, index: number, key: string, turn?: ArtifactTurn): React.ReactNode => {
  if (!ARTIFACT_RENDERERS[artifact.type]) return null;
  // A settled acting card is one quiet line with no controls (D3): no widget chrome either (no
  // density toggle, no resize handle, no refresh).
  const settled = turn && ACTING_TYPES[artifact.type]?.(artifact.data, turn);
  // Every artifact is wrapped so a malformed `data` payload (artifact.data is `unknown`)
  // can't blank the whole message — it degrades to a small inline notice instead.
  return (
    <ArtifactBoundary key={key} label={artifact.type} of={artifact}>
      {settled ? ARTIFACT_RENDERERS[artifact.type](artifact.data, index, turn) : <LiveArtifact artifact={artifact} turn={turn} />}
    </ArtifactBoundary>
  );
};

// Large/interactive artifacts (maps, itineraries, code, research) get a roomier
// column in the gallery so they stay legible; compact cards (market quotes, charts,
// KPI boards, news) ride a narrower column so several pack into view at once — e.g.
// "compare gold, oil and the S&P" → three quote cards you swipe through instead of a
// tall stack you scroll past.
const WIDE_IN_GALLERY = new Set(['live_board', 'weather', 'map', 'directions', 'places_results', 'video_results', 'image_results', 'swarm_trace', 'agent_activity', 'recipe_card', 'recipe_run', 'research_report', 'quiz', 'document', 'flashcards', 'sql_exercise', 'resource_bundle', 'files', 'code_exercise', 'generative_ui', 'dashboard', 'learning_path', 'itinerary', 'trip_board', 'ticker_tape', 'portfolio', 'goal_tracker', 'code_review', 'live_monitor', 'macro_tiles', 'econ_calendar', 'earnings_calendar', 'central_bank_watch', 'company_filings', 'launch_schedule', 'sports_board', 'screen_title', 'departure_board', 'book_finder', 'reading_shelf', 'product_finder', 'recall_watch', 'evidence_board', 'car_chooser', 'rent_or_buy', 'game_deals', 'medicine_leaflet', 'sky_tonight', 'pnl_calendar', 'flight_status', 'flight_results', 'local_cheatsheet', 'cook_along', 'widget_stack', 'stock_comparison', 'react_component', 'code_studio', 'game', 'email_inbox', 'email_unread', 'email_compose', 'calendar_agenda', 'calendar_event_draft', 'email_draft', 'deck_draft', 'design_3d']);

// When an assistant turn produces several cards, present them as a horizontal
// scrolling gallery (snap + edge fades + arrows + dots) rather than a tall vertical
// stack — this is the chat's answer to "I'm scrolling through quite a bit".
export const ChatArtifacts: React.FC<{ artifacts?: ChatArtifact[] }> = ({ artifacts }) => {
  const turns = useContext(ArtifactTurnsContext);
  const ref = artifacts && artifacts.length ? turns?.turnFor(artifacts) ?? null : null;
  // Re-render when a write of one of THIS turn's acting artifacts starts or ends (a calendar Confirm
  // started by a view that has since unmounted), and only then.
  const writeKeys = ref && artifacts ? artifacts.flatMap((a, i) => (ACTING_TYPES[a.type] ? keysOf(artifactTurnOf(ref, artifacts, i, false)) : [])) : [];
  const writing = useSyncExternalStore(
    subscribeChatStreams,
    () => writeKeys.filter(isArtifactWriteInFlight).join('|'),
    () => ''
  );
  if (!artifacts || artifacts.length === 0) return null;
  const inFlight = new Set(writing ? writing.split('|') : []);
  const turnOf = (i: number): ArtifactTurn | undefined => {
    if (!ref || !(ACTING_TYPES[artifacts[i].type] || TOLD_TYPES.has(artifacts[i].type) || LIVE_TYPES.has(artifacts[i].type))) return undefined;
    const t = artifactTurnOf(ref, artifacts, i, false);
    return { ...t, writing: keysOf(t).some((k) => inFlight.has(k)) };
  };
  const keys = artifactKeys(artifacts);
  // Keys and turn state follow each artifact's index in the TURN (not in the filtered list). A 3D design the model
  // built and then fixed in the same answer is one card, the last (services/chatDesign3d.ts): the turn keeps them all.
  const items = drawnCards(artifacts)
    .filter(({ artifact: a }) => ARTIFACT_RENDERERS[a.type])
    .map(({ artifact: a, index: i }) => ({ key: keys[i], node: renderArtifact(a, i, keys[i], turnOf(i)), wide: WIDE_IN_GALLERY.has(a.type), last: a.type === 'next_routes' }));
  if (items.length === 0) return null;
  // What is still to do stands under the other cards: in a row of cards its button would be a swipe away.
  const row = items.filter((item) => !item.last);
  return (
    <>
      {/* One card goes through the set as well: drawn another way it would start over when a second one arrives. */}
      {row.length ? <WidgetGallery items={row} /> : null}
      {items.filter((item) => item.last).map((item, i) => (
        <div key={item.key} className={row.length || i ? 'mt-3 min-w-0' : 'min-w-0'}>{item.node}</div>
      ))}
    </>
  );
};
