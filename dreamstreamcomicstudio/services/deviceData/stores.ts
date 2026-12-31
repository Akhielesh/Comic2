// Everything the app keeps in a browser, and what becomes of each when its person deletes their account. erase.ts reads
// this list and nothing else, and stores.test.ts reads the code: a store that is not on the list fails it.
// The rule in words: docs/features/account-deletion.md ("What a browser keeps").
import { PERSONAL } from './personal';

/** By name, or by how the name begins (`*`). In localStorage or in this tab's sessionStorage. */
export const STORES = {
  /** One account's at a time; put away and brought back by personal.ts. */
  personal: PERSONAL,
  /** Holds rows of several accounts, each tagged with its owner (services/board/owner.ts) or filed under the account. */
  rows: [
    'ds.products.v1',
    'ds.games.v1',
    'ds.homes.v1',
    'ds.evidence.v1',
    'ds.trip.v1',
    'ds.cook.v1',
    'ds.board.timers.v1',
    'ds.savedStories.v1',
    'ds.board.history.v1',
    'ds.dashboards.v1',
    'ds.dashboards.v2',
    'ds.dashboards.gone.v1',
    'ds.space.sync.v1',
    'ds.board.signals.v1',
    'ds.board.hadRows.v1',
    'ds.chat.payWith'
  ],
  /** The account is part of the name. */
  named: [
    'ds.own.v1:*',
    'ds.readerNotes.v1:*',
    'ds.assistant.thread.v1.*',
    'ds.assistant.director-notes.v1.*',
    'ds.composer-draft.v1.*',
    'ds.reader.asks.v1.*',
    'ds.studio.lastSeen.v1.*',
    'ds.studio.lastTab.v1.*',
    'ds.library.layout.v1.u.*',
    'ds.library.autosave.v1.*',
    'ds.library.autosaved.v1.*',
    'ds.library.reads.v1.originals.*',
    'ds.library.empty.v1.*',
    'ds.notifyAsk.*',
    'ds.comic-voice.v1:*',
    'ds:nudge:dob:*',
    'comic.studio-guide.v1.*',
    'comicstudio.new-idea.*',
    'cs.coach.editor:*',
    'dreamstream.image-draft.*',
    'dreamstream_chat_sync_base:*',
    'dreamstream_chat_memory:*',
    'dreamstream_chat_memory_connected:*',
    'dreamstream_chat_agents:*',
    'dreamstream_project_likes:*',
    'ds-call-pending:*'
  ],
  /** Gone at every sign-out already, so there is nothing left to take (contexts/AuthContext.tsx, live/accountPurge.ts). */
  signOut: [
    'dreamstream_auth_token',
    'dreamstream_api_keys_v2',
    'dreamstream_api_keys_migrated',
    'dreamstream_account_keys_meta',
    'dreamstream_openrouter_key',
    'dreamstream_flux_key',
    'dreamstream_model_keys',
    'dreamstream_model_selection',
    'dreamstream_image_model_id',
    'dreamstream_image_provider',
    'dreamstream_settings',
    'dreamstream_source_governance',
    'ds.localDataOwner',
    'ds.pendingSignIn',
    'ds.memberReferral.pending',
    'ds-live-owner',
    'ds-live-prefs',
    'ds-live-prefs-saved-at',
    'ds-live-my-events',
    'ds-live-my-recordings',
    'ds-live-welcome-ticket',
    'ds-live-unconfirmed-revokes',
    'ds-call-ring',
    'ds-calls-seen',
    'ds-monitor-push-*',
    'ds-monitor-setup-*',
    'ds-monitor-setup-hidden-*',
    'ds-monitor-zones-*',
    'ds-monitor-stats-*',
    'ds-monitor-silent-*',
    'ds-monitor-cam-*',
    'ds-track-queue-*',
    'ds-usage-checked-*',
    'ds-usage-device-*',
    'ds-usage-meetings',
    'ds-usage-nights-*',
    'ds-usage-notice-*',
    'ds-usage-relay-*'
  ],
  /** What this tab was in the middle of. It goes with the tab, and at once when the account goes. */
  tab: [
    'dreamstream_chat_pending_model',
    'dreamstream_chat_pending_seeds',
    'dreamstream_ui_state:*',
    'ds_chat_asked_runs',
    'ds.chat.scroll.v1',
    'ds.scroll.*',
    'ds.library.reads.v1.guest',
    'ds.library.layout.v1.guest',
    'comicstudio.queue.v1.*',
    'comicstudio.library-look.v1',
    'comicstudio.reader.intro.*',
    'ds-live-create-schedule',
    'ds-live-intent:*',
    'ds-live-joined-*',
    'ds-monitor-focus',
    'lv-token-*'
  ],
  /** Stream Studio keeps one account's data at a time and says whose (`ds-live-owner`). */
  stream: [
    'ds-call-names',
    'ds-calls-ok',
    'ds-live-viewer-name',
    'ds-live-recent-emoji',
    'ds-live-unsaved-recordings',
    'ds-live-discard-later',
    'ds-e2e-cams-*',
    'ds-relay-seq-*',
    'ds-monitor-caps-*',
    'ds-track-*'
  ],
  /** Comics of the first version, before accounts. They are the account's that services/localOwner.ts gave them to. */
  beforeAccounts: ['dreamstream_projects']
} as const;

/** What stays, and why: it is about the device, or it says nothing about the person. */
export const KEPT: Readonly<Record<string, readonly string[]>> = {
  'how the app looks, sounds and is laid out on this device': [
    'ds.theme.v1',
    'ds.design3d.look.v1',
    'ds.comic-theme.v1',
    'ds.alerts.v1',
    'ds.dictation.v1',
    'ds.newsReader.v1',
    'ds.reader.behind.v1',
    'ds.reader.hue.v1',
    'ds.reader.night.v1',
    'ds.reader.rail.v1',
    'ds.reader.speed.v1',
    'ds.reader.wrap.code.v1',
    'ds.reader.wrap.even.v1',
    'ds.reader.wrap.text.v1',
    'ds.videoCorner.v1',
    'ds.videoDock.width.v1',
    'ds.split.*',
    'ds.game.muted.v1',
    'ds.flashcards.how.v1',
    'ds.admin.costs.days',
    'ds_chat_sidebar_slim',
    'ds_library_layout',
    'ds_library_sort',
    'comicstudio.book.open',
    'comicstudio.inspector.units',
    'comicstudio.mode',
    'comicstudio.reader.lang',
    'comicstudio.reader.lowpower',
    'comicstudio.reader.mode',
    'comicstudio.reader.prefs.v1',
    'comicstudio.split',
    'comicstudio.timeline.thumb-height.phone',
    'comicstudio.timeline.thumb-height.wide',
    'comicstudio.voiceAutoSend',
    'cs.haptics',
    'cs.pages.cols',
    'cs.split.mode.*',
    'dreamstream.comic-panel',
    'reader_fx',
    'reader_sound',
    'studio.focus',
    'studio.theme',
    'ds-live-appearance',
    'ds-live-create-advanced',
    'ds-bedside-video',
    'ds-cam-scene',
    'ds-calls-relay',
    'ds-monitor-autodim',
    'ds-monitor-cal',
    'ds-monitor-cues',
    'ds-monitor-device',
    'ds-monitor-eid-seq',
    'ds-monitor-hear-while-talking',
    'ds-monitor-lens',
    'ds-monitor-view'
  ],
  'a card left open or closed, filed under a number that cannot be read back': ['ds.widget.prefs.v2'],
  'a tip or a notice that was seen once': [
    'comicstudio.editor.proTips',
    'comicstudio.modelStatus.dismissed',
    'cs.coach.editor',
    'cs.editor.tools',
    'reader_ios_fullscreen_note',
    'ds-live-tour-*',
    'ds-live-cloud-copy-notice',
    'ds-mfa-nudge-dismissed',
    'ds-alerts-legacy-clear'
  ],
  'the steps of signing in, which end by themselves': [
    'dreamstream_auth_persist',
    'dreamstream_last_active_at',
    'ds.appHandoff',
    'ds.appPickPlace',
    'ds.appSignedOut',
    'ds.appleSignIn.attempt',
    'ds.googleSignIn.attempt',
    'ds.postLoginNext',
    'ds.studioPath',
    'ds_pending_invite_code'
  ],
  'a random number for this browser or this visit': ['dreamstream_device_id', 'dreamstream_local_user_id', 'ds_telemetry_session_id'],
  'a copy of a public list, or how a page load went': ['dreamstream_model_catalog_v1', 'ds.comic.library.v1', 'dreamstream_lazy_import_retry'],
  'a guest pass, which belongs to the link somebody shared': ['ds-monitor-guest-*'],
  'whose this browser and its oldest rows are; erase.ts takes the account out of them last': ['ds.own.holder.v1', 'ds.eraseAccount.v1', 'ds.unownedDataOwner', 'ds.dashboards.beforeOwners.v1']
};

export type DatabaseRule =
  /** Every row says whose it is. */
  | 'rows'
  /** Emptied at every sign-out. */
  | 'sign-out'
  /** Stream Studio's, removed whole. */
  | 'stream'
  /** From before accounts, removed whole. */
  | 'before-accounts';
export const DATABASES: Readonly<Record<string, DatabaseRule>> = {
  dreamstream_books: 'rows',
  dreamstream_chat: 'rows',
  dreamstream_local_cache: 'rows',
  'ds-board-data': 'rows',
  'ds-board-tiles': 'sign-out',
  dreamstream_library: 'sign-out',
  'ds-live-save': 'stream',
  'ds-keys': 'stream',
  dreamstream_db: 'before-accounts',
  dreamstream_comic_studio: 'before-accounts'
};

/** Downloads that are the same for everybody. */
export const CACHES = ['transformers-cache', 'ds-monitor-models-v1', 'ds-sw-state'] as const;
