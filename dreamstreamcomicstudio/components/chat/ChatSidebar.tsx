import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Plus, MoreVertical, MoreHorizontal, Trash2, Pencil, ArrowLeft, GitBranch, Check, X,
  FolderPlus, ChevronDown, ChevronRight, FolderInput, Loader2, Search, Library,
  LayoutDashboard, LayoutGrid, Wrench, Settings, PanelLeftClose, PanelLeftOpen,
  Sun, Moon, Monitor, Grip, User as UserIcon
} from 'lucide-react';
import type { ChatSession, ChatProject } from '../../services/chatStorage';
import { iconByName, colorByKey } from '../../services/chatProjectStyle';
import { useTheme, type ThemePreference } from '../../services/theme';
import { inAppWebView } from '../../services/appHost';
import { useAccount } from '../account/AccountContext';
import { requestAccountSettings } from '../account/accountNav';
import { useStudioNav } from '../nav/StudioNav';
import { StudioBrand, StudioSwitcher } from '../nav/StudioSwitcher';
import { NotificationBell } from '../NotificationBell';
import { IconButton } from '../ds/IconButton';
import { isImeComposing } from '../ds/enterKey';
import {
  SIDEBAR_BG, HAIRLINE, MENU, MENU_ITEM, MUTED, INK, LABEL, TRANSITION,
  PRIMARY_BTN, CONTROL_BTN, NAV_ROW, NAV_ROW_ACTIVE, RAIL_ROW, RAIL_ROW_ACTIVE,
  ACCENT_TEXT, ACCENT_BG, FOCUS_RING, DENSITY
} from './studioDesign';

// Touch (pointer: coarse): every row, menu row and icon control in the chat sidebar is a 44 px target. The shared
// recipes stay as they are for the other places that use them (the reader, the site header).
const SIDE_ROW = `${NAV_ROW} ${DENSITY.coarse}`;
const SIDE_ROW_ACTIVE = `${NAV_ROW_ACTIVE} ${DENSITY.coarse}`;
const SIDE_MENU_ITEM = `${MENU_ITEM} ${DENSITY.coarse}`;
/** The folded rail's icon buttons. */
const RAIL_BTN = `grid place-items-center ${DENSITY.coarseSquare}`;

/**
 * Close a menu on a click outside it or on Escape (CHAT-0, nav N-8: menus ignored Escape). Escape is
 * marked handled, so the phone drawer around the sidebar stays open, and focus returns to the button
 * that opened the menu.
 */
const useDismissableMenu = (
  open: boolean,
  close: () => void,
  containerRef: React.RefObject<HTMLElement | null>,
  triggerRef: React.RefObject<HTMLButtonElement | null>
) => {
  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      close();
      triggerRef.current?.focus();
    };
    document.addEventListener('mousedown', onClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onClick);
      document.removeEventListener('keydown', onKey);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
};

interface ChatSidebarProps {
  sessions: ChatSession[];
  projects: ChatProject[];
  activeId: string | null;
  /** Ids of chats currently generating an answer (shows a spinner). */
  generatingIds?: ReadonlySet<string>;
  /** Ids of chats with an answer the person has not seen yet (an ink dot until the chat is opened). */
  unseenIds?: ReadonlySet<string>;
  hasMemory: boolean;
  /** Which main view is showing — used to highlight Library/Dashboards rows. */
  view?: 'chat' | 'home' | 'library' | 'dashboards' | 'gallery';
  /** Admin-only surfaces (Tools, Gallery) are hidden unless true. */
  isAdmin?: boolean;
  userName?: string;
  userEmail?: string;
  planLabel?: string;
  onSelect: (id: string) => void;
  onNew: () => void;
  onDelete: (id: string) => void;
  onRename: (id: string, title: string) => void;
  onMoveToProject: (sessionId: string, projectId: string | null) => void;
  onNewProject: () => void;
  onEditProject: (project: ChatProject) => void;
  onDeleteProject: (projectId: string) => void;
  onEditMemory: () => void;
  onBack: () => void;
  /** Opens the command palette. */
  onOpenSearch: () => void;
  onOpenLibrary: () => void;
  onOpenDashboards: () => void;
  onOpenGallery: () => void;
  onOpenTools: () => void;
}

// ---------------------------------------------------------------------------
// Session row — single truncated line, quiet hover, kebab on hover/touch.
// ---------------------------------------------------------------------------

const SessionRow: React.FC<{
  session: ChatSession;
  projects: ChatProject[];
  active: boolean;
  generating?: boolean;
  /** An answer landed while the person was elsewhere. */
  unseen?: boolean;
  onSelect: () => void;
  onDelete: () => void;
  onRename: (title: string) => void;
  onMoveToProject: (projectId: string | null) => void;
}> = ({ session, projects, active, generating, unseen, onSelect, onDelete, onRename, onMoveToProject }) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(session.title);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  useDismissableMenu(menuOpen, () => setMenuOpen(false), menuRef, menuButtonRef);

  const commitRename = () => {
    const next = draft.trim();
    if (next && next !== session.title) onRename(next);
    setEditing(false);
  };

  if (editing) {
    return (
      <div className={`flex items-center gap-1 rounded-lg ${HAIRLINE} px-2 py-1 ${active ? 'bg-[var(--ds-accent-soft)]' : 'bg-[var(--ds-surface-soft)]'}`}>
        <input
          autoFocus
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            // Enter while an IME is composing (Japanese, Chinese, Korean…) picks a candidate: never commit then
            // (keys P3-K0; Safari reports keyCode 229 with isComposing false), and its Escape cancels the composition,
            // not the rename — the shared rule, components/ds/enterKey.ts. The key goes no further either: the phone
            // drawer around the sidebar closes on an Escape that reaches the window.
            if (isImeComposing(e)) {
              e.stopPropagation();
              return;
            }
            if (e.key === 'Enter') commitRename();
            if (e.key === 'Escape') {
              // Handled here: the phone drawer around the sidebar stays open (it closes on an unhandled Escape).
              e.preventDefault();
              setEditing(false);
            }
          }}
          className={`flex-1 min-w-0 text-base sm:text-[13px] outline-none bg-transparent font-medium ${INK}`}
        />
        <button onClick={commitRename} aria-label="Save name" className={`tap-target grid place-items-center p-1 ${DENSITY.coarseSquare} text-[var(--ds-success-text)] hover:scale-110`}><Check className="w-3.5 h-3.5" /></button>
        <button onClick={() => setEditing(false)} aria-label="Cancel rename" className={`tap-target grid place-items-center p-1 ${DENSITY.coarseSquare} ${MUTED} hover:scale-110`}><X className="w-3.5 h-3.5" /></button>
      </div>
    );
  }

  return (
    <div
      draggable
      onDragStart={(e) => { e.dataTransfer.setData('text/session', session.id); e.dataTransfer.effectAllowed = 'move'; }}
      // Touch: the row is 44 px and its button fills it (no padding band above or below that the button does not own).
      className={`group relative flex items-center gap-1.5 cursor-pointer coarse:min-h-11 ${active ? RAIL_ROW_ACTIVE : RAIL_ROW} coarse:py-0`}
      onClick={onSelect}
    >
      {/* The row is a real button (keyboard: Tab to it, Enter/Space to open the chat); the
          surrounding padding still opens it on a click. */}
      <button
        type="button"
        onClick={(e) => { e.stopPropagation(); onSelect(); }}
        aria-current={active ? 'true' : undefined}
        className={`flex flex-1 min-w-0 items-center gap-1.5 self-stretch rounded-md text-left ${FOCUS_RING}`}
      >
        {generating && <Loader2 aria-hidden className={`w-3.5 h-3.5 shrink-0 ${ACCENT_TEXT} animate-spin`} />}
        {/* The answer landed while the person was elsewhere: an ink dot in the spinner's place until the chat is opened. */}
        {!generating && unseen && (
          <span data-chat-unseen="" className="inline-flex w-3.5 h-3.5 shrink-0 items-center justify-center" aria-hidden>
            <span className="block size-2 rounded-full bg-[var(--ds-ink)]" />
          </span>
        )}
        {!generating && !unseen && session.parentSessionId && <GitBranch aria-hidden className="w-3.5 h-3.5 shrink-0 text-[var(--ds-muted)]" />}
        <span className={`flex-1 min-w-0 truncate ${active ? `font-medium ${INK}` : 'text-[var(--ds-ink)]'}`}>{session.title}</span>
        {generating && <span className="sr-only">(answering)</span>}
        {!generating && unseen && <span className="sr-only">(new answer)</span>}
      </button>

      <div ref={menuRef} className="relative shrink-0">
        <button
          ref={menuButtonRef}
          onClick={(e) => { e.stopPropagation(); setMenuOpen((v) => !v); }}
          className={`tap-target p-1 rounded-md ${MUTED} hover:text-[var(--ds-ink)] hover:bg-[var(--ds-hover)] ${TRANSITION} ${FOCUS_RING} ${menuOpen ? 'opacity-100' : 'hover-reveal'}`}
          title="Options"
          aria-label={`Options for ${session.title}`}
          aria-expanded={menuOpen}
        >
          <MoreVertical className="w-3.5 h-3.5" />
        </button>
        {menuOpen && (
          <div className={`absolute right-0 top-7 z-30 w-44 ${MENU} py-1 max-h-72 overflow-y-auto`}>
            <button onClick={(e) => { e.stopPropagation(); setMenuOpen(false); setDraft(session.title); setEditing(true); }} className={SIDE_MENU_ITEM}>
              <Pencil className="w-3.5 h-3.5" /> Rename
            </button>
            <button onClick={(e) => { e.stopPropagation(); setMenuOpen(false); onDelete(); }} className={`${SIDE_MENU_ITEM} text-[var(--ds-danger-text)] hover:bg-[var(--ds-status-error-tint)]`}>
              <Trash2 className="w-3.5 h-3.5" /> Delete
            </button>
            <div className="border-t border-[var(--ds-hairline)] my-1" />
            <div className={`px-3 py-0.5 ${LABEL} flex items-center gap-1`}><FolderInput className="w-3 h-3" /> Move to</div>
            <button onClick={(e) => { e.stopPropagation(); setMenuOpen(false); onMoveToProject(null); }} className={`${SIDE_MENU_ITEM} ${!session.projectId ? 'font-semibold' : ''}`}>
              {!session.projectId && <Check className="w-3 h-3" />} Unfiled
            </button>
            {projects.map((p) => {
              const Icon = iconByName(p.icon);
              return (
                <button key={p.id} onClick={(e) => { e.stopPropagation(); setMenuOpen(false); onMoveToProject(p.id); }} className={`${SIDE_MENU_ITEM} ${session.projectId === p.id ? 'font-semibold' : ''}`}>
                  <Icon className="w-3.5 h-3.5" /> <span className="truncate">{p.name}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

// ---------------------------------------------------------------------------
// Project group — small-caps label with a tiny options affordance; drop target.
// ---------------------------------------------------------------------------

const ProjectGroup: React.FC<{
  project: ChatProject;
  sessions: ChatSession[];
  collapsed: boolean;
  dragOver: boolean;
  onToggle: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onDropSession: (e: React.DragEvent) => void;
  onDragOver: (e: React.DragEvent) => void;
  onDragLeave: () => void;
  renderSession: (s: ChatSession) => React.ReactNode;
}> = ({ project, sessions, collapsed, dragOver, onToggle, onEdit, onDelete, onDropSession, onDragOver, onDragLeave, renderSession }) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const Icon = iconByName(project.icon);
  // Swatch kept for project identity, rendered as a quiet dot.
  const swatch = colorByKey(project.color);
  useDismissableMenu(menuOpen, () => setMenuOpen(false), menuRef, menuButtonRef);

  return (
    <div
      onDrop={onDropSession}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      className={`rounded-lg border ${dragOver ? 'border-[var(--ds-accent)] border-dashed bg-[var(--ds-accent-soft)]' : 'border-transparent'} ${TRANSITION}`}
    >
      <div className={`group flex items-center gap-1 rounded-lg px-1.5 py-1 ${DENSITY.coarse} coarse:py-0 hover:bg-[var(--ds-hover)] ${TRANSITION}`}>
        <button onClick={onToggle} aria-expanded={!collapsed} className={`flex items-center gap-1.5 min-w-0 flex-1 self-stretch rounded-md ${FOCUS_RING}`}>
          {collapsed ? <ChevronRight className="w-3 h-3 shrink-0 text-[var(--ds-muted)]" /> : <ChevronDown className="w-3 h-3 shrink-0 text-[var(--ds-muted)]" />}
          <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${swatch.dot}`} aria-hidden />
          <Icon className="w-3 h-3 shrink-0 text-[var(--ds-muted)]" />
          <span className={`${LABEL} truncate`}>{project.name}</span>
          <span className="text-[10px] text-[var(--ds-muted)] shrink-0">{sessions.length}</span>
        </button>
        <div ref={menuRef} className="relative">
          <button ref={menuButtonRef} onClick={() => setMenuOpen((v) => !v)} title="Project options" aria-label={`Options for ${project.name}`} aria-expanded={menuOpen} className={`tap-target p-1 rounded-md ${MUTED} hover:text-[var(--ds-ink)] hover:bg-[var(--ds-hover)] ${TRANSITION} ${FOCUS_RING} ${menuOpen ? 'opacity-100' : 'hover-reveal'}`}>
            <MoreHorizontal className="w-3.5 h-3.5" />
          </button>
          {menuOpen && (
            <div className={`absolute right-0 top-7 z-30 w-36 ${MENU} py-1`}>
              <button onClick={() => {
                // The menu item unmounts; let the dialog capture its persistent return target.
                menuButtonRef.current?.focus();
                setMenuOpen(false);
                onEdit();
              }} className={SIDE_MENU_ITEM}><Pencil className="w-3.5 h-3.5" /> Edit</button>
              <button onClick={() => { setMenuOpen(false); onDelete(); }} className={`${SIDE_MENU_ITEM} text-[var(--ds-danger-text)] hover:bg-[var(--ds-status-error-tint)]`}><Trash2 className="w-3.5 h-3.5" /> Delete</button>
            </div>
          )}
        </div>
      </div>
      {!collapsed && (
        <div className="pl-3 pt-0.5 space-y-px">
          {sessions.length === 0 ? (
            <p className="text-[10px] text-[var(--ds-muted)] px-2 py-1">Drag chats here</p>
          ) : (
            sessions.map(renderSession)
          )}
        </div>
      )}
    </div>
  );
};

// ---------------------------------------------------------------------------
// Recents bucketing — Today / Yesterday / Previous 7 days / Older.
// ---------------------------------------------------------------------------

const RECENT_BUCKETS = ['Today', 'Yesterday', 'Previous 7 days', 'Older'] as const;
type RecentBucket = (typeof RECENT_BUCKETS)[number];

const DAY_MS = 86_400_000;

const bucketOf = (ts: number, startOfToday: number): RecentBucket => {
  if (ts >= startOfToday) return 'Today';
  if (ts >= startOfToday - DAY_MS) return 'Yesterday';
  if (ts >= startOfToday - 7 * DAY_MS) return 'Previous 7 days';
  return 'Older';
};

// ---------------------------------------------------------------------------
// Footer account menu — avatar dot + identity + theme, Chat's settings and the account's.
// ---------------------------------------------------------------------------

const THEME_OPTIONS: { value: ThemePreference; label: string; icon: React.FC<{ className?: string }> }[] = [
  { value: 'light', label: 'Light', icon: Sun },
  { value: 'dark', label: 'Dark', icon: Moon },
  { value: 'system', label: 'System', icon: Monitor }
];

const FooterAccount: React.FC<{
  userName: string;
  subLine: string;
  onEditMemory: () => void;
  onBack: () => void;
}> = ({ userName, subLine, onEditMemory, onBack }) => {
  const { preference, setPreference } = useTheme();
  const { person } = useAccount();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  useDismissableMenu(open, () => setOpen(false), ref, triggerRef);

  const initial = (userName.trim()[0] || '?').toUpperCase();

  return (
    <div ref={ref} className="relative">
      {open && (
        <div className={`absolute bottom-full left-0 right-0 mb-1.5 z-40 ${MENU} py-1`}>
          <div className={`px-3 pt-1 pb-0.5 ${LABEL}`}>Theme</div>
          {THEME_OPTIONS.map(({ value, label, icon: Icon }) => (
            <button key={value} onClick={() => setPreference(value)} className={SIDE_MENU_ITEM}>
              <Icon className="w-3.5 h-3.5" />
              <span className="flex-1">{label}</span>
              {preference === value && <Check className={`w-3.5 h-3.5 ${ACCENT_TEXT}`} />}
            </button>
          ))}
          <div className="border-t border-[var(--ds-hairline)] my-1" />
          <button onClick={() => { setOpen(false); onEditMemory(); }} className={SIDE_MENU_ITEM}>
            <Settings className="w-3.5 h-3.5" /> {inAppWebView() ? 'Settings' : 'Chat settings'}
          </button>
          {person && !inAppWebView() && (
            <button onClick={() => { setOpen(false); requestAccountSettings('profile'); }} className={SIDE_MENU_ITEM}>
              <UserIcon className="w-3.5 h-3.5" /> Account and settings
            </button>
          )}
          {/* Everywhere else the studio menu at the top leads out; the iPhone and iPad app has none. */}
          {inAppWebView() && (
            <button onClick={() => { setOpen(false); onBack(); }} className={SIDE_MENU_ITEM}>
              <ArrowLeft className="w-3.5 h-3.5" /> Back to app
            </button>
          )}
        </div>
      )}
      <button
        ref={triggerRef}
        onClick={() => setOpen((v) => !v)}
        className={`w-full flex items-center gap-2.5 rounded-lg px-2 py-1.5 ${DENSITY.coarse} hover:bg-[var(--ds-hover)] ${TRANSITION} ${FOCUS_RING} text-left`}
        title={inAppWebView() ? 'Account, theme & exit' : 'Account, theme and settings'}
        aria-expanded={open}
      >
        <span className={`w-7 h-7 rounded-full ${ACCENT_BG} text-white flex items-center justify-center text-[11px] font-semibold shrink-0`} aria-hidden>
          {initial}
        </span>
        <span className="flex-1 min-w-0">
          <span className={`block truncate text-[13px] font-medium ${INK}`}>{userName}</span>
          <span className={`block truncate text-[11px] ${MUTED}`}>{subLine}</span>
        </span>
        <ChevronDown className={`w-3.5 h-3.5 shrink-0 ${MUTED} ${TRANSITION} ${open ? '' : 'rotate-180'}`} />
      </button>
    </div>
  );
};

// ---------------------------------------------------------------------------
// Sidebar
// ---------------------------------------------------------------------------

/** Notifications, as every studio with the site's header has them. The iPhone and iPad app shows its own. */
const ChatBell: React.FC = () => {
  const { navigate } = useStudioNav();
  return navigate && !inAppWebView() ? <NotificationBell onNavigate={navigate} align="start" size="default" /> : null;
};

// Memoized: an answer streaming in changes the open chat many times a second, and none of it shows here.
// AIChatPlatform passes the same list until something this list shows has changed.
const ChatSidebarView: React.FC<ChatSidebarProps> = ({
  sessions, projects, activeId, generatingIds, unseenIds, hasMemory, isAdmin = false, view = 'chat',
  userName, userEmail, planLabel,
  onSelect, onNew, onDelete, onRename, onMoveToProject,
  onNewProject, onEditProject, onDeleteProject, onEditMemory, onBack,
  onOpenSearch, onOpenLibrary, onOpenDashboards, onOpenGallery, onOpenTools
}) => {
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [dragOver, setDragOver] = useState<string | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  // Slim mode: the whole sidebar folds to an icon rail (persisted) so the conversation
  // gets the width — the #1 "wasted space" complaint about the chat layout.
  const [slim, setSlim] = useState<boolean>(() => {
    try { return window.localStorage.getItem('ds_chat_sidebar_slim') === '1'; } catch { return false; }
  });
  const setSlimPersist = (v: boolean) => {
    setSlim(v);
    try { window.localStorage.setItem('ds_chat_sidebar_slim', v ? '1' : '0'); } catch { /* private mode */ }
  };

  const byProject = useMemo(() => {
    const map = new Map<string, ChatSession[]>();
    const unfiled: ChatSession[] = [];
    for (const s of sessions) {
      // Don't list a chat until it actually has messages — an untouched "New chat"
      // placeholder (and any empty rows left over from older builds) stays out of the
      // list, so opening a new chat never piles up blank entries in the sidebar.
      if (s.turns.length === 0) continue;
      if (s.projectId && projects.some((p) => p.id === s.projectId)) {
        const list = map.get(s.projectId) || [];
        list.push(s);
        map.set(s.projectId, list);
      } else {
        unfiled.push(s);
      }
    }
    return { map, unfiled };
  }, [sessions, projects]);

  // Recents, time-bucketed and newest-first inside each bucket.
  const recents = useMemo(() => {
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const buckets = new Map<RecentBucket, ChatSession[]>();
    const sorted = [...byProject.unfiled].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    for (const s of sorted) {
      const key = bucketOf(s.updatedAt || 0, startOfToday);
      const list = buckets.get(key) || [];
      list.push(s);
      buckets.set(key, list);
    }
    return buckets;
  }, [byProject.unfiled]);

  const toggle = (id: string) => setCollapsed((prev) => {
    const next = new Set(prev);
    next.has(id) ? next.delete(id) : next.add(id);
    return next;
  });

  const dropHandler = (projectId: string | null) => (e: React.DragEvent) => {
    e.preventDefault();
    const sid = e.dataTransfer.getData('text/session');
    if (sid) onMoveToProject(sid, projectId);
    setDragOver(null);
  };
  const allowDrop = (key: string) => (e: React.DragEvent) => { e.preventDefault(); setDragOver(key); };

  const renderSession = (s: ChatSession) => (
    <SessionRow
      key={s.id}
      session={s}
      projects={projects}
      active={s.id === activeId}
      generating={generatingIds?.has(s.id)}
      unseen={s.id !== activeId && !!unseenIds?.has(s.id)}
      onSelect={() => onSelect(s.id)}
      onDelete={() => onDelete(s.id)}
      onRename={(title) => onRename(s.id, title)}
      onMoveToProject={(projectId) => onMoveToProject(s.id, projectId)}
    />
  );

  const displayName = userName?.trim() || userEmail?.split('@')[0] || 'Guest';
  const subLine = planLabel || userEmail || 'Chats stored on this device';

  // Folded: a slim icon rail with the essentials; one click re-opens.
  if (slim) {
    return (
      <div className={`w-12 shrink-0 h-full flex flex-col items-center border-r border-[var(--ds-hairline)] ${SIDEBAR_BG} py-3 gap-1.5 transition-all duration-200`}>
        <StudioSwitcher place="chat" icon={<Grip className="w-4 h-4" aria-hidden />} className={`${CONTROL_BTN} p-1.5 ${RAIL_BTN}`} />
        <button onClick={() => setSlimPersist(false)} title="Expand sidebar" aria-label="Expand sidebar" className={`${CONTROL_BTN} p-1.5 ${RAIL_BTN}`}>
          <PanelLeftOpen className="w-4 h-4" />
        </button>
        <ChatBell />
        {/* A phone on its side is shorter than the rail: these scroll. The bell stays out, or its panel would be cut. */}
        <div className="-my-0.5 flex min-h-0 w-full flex-1 flex-col items-center gap-1.5 overflow-y-auto overflow-x-hidden py-0.5">
          <button onClick={onNew} title="New chat" aria-label="New chat" className={`rounded-xl p-1.5 ${RAIL_BTN} ${PRIMARY_BTN}`}>
            <Plus className="w-4 h-4" />
          </button>
          <button onClick={onOpenSearch} title="Search" aria-label="Search" className={`${CONTROL_BTN} p-1.5 ${RAIL_BTN}`}>
            <Search className="w-4 h-4" />
          </button>
          <button onClick={onOpenLibrary} title="Library" aria-label="Library" aria-current={view === 'library' ? 'page' : undefined} className={`${CONTROL_BTN} p-1.5 ${RAIL_BTN} ${view === 'library' ? 'bg-[var(--ds-accent-soft)]' : ''}`}>
            <Library className="w-4 h-4" />
          </button>
          <button onClick={onOpenDashboards} title="Dashboards" aria-label="Dashboards" aria-current={view === 'dashboards' ? 'page' : undefined} className={`${CONTROL_BTN} p-1.5 ${RAIL_BTN} ${view === 'dashboards' ? 'bg-[var(--ds-accent-soft)]' : ''}`}>
            <LayoutDashboard className="w-4 h-4" />
          </button>
          <div className="flex-1" />
          <button onClick={onEditMemory} title="Settings, memory, agents & tools" aria-label="Settings" className={`${CONTROL_BTN} p-1.5 ${RAIL_BTN} ${hasMemory ? 'bg-[var(--ds-accent-soft)]' : ''}`}>
            <Settings className="w-4 h-4" />
          </button>
          {inAppWebView() && (
            <button onClick={onBack} title="Back to app" aria-label="Back to app" className={`${CONTROL_BTN} p-1.5 ${RAIL_BTN}`}>
              <ArrowLeft className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    // With 44 px buttons beside it, the studio's name needs the extra width.
    <div className={`w-64 ${inAppWebView() ? '' : 'coarse:w-72'} max-w-[85vw] shrink-0 h-full flex flex-col border-r border-[var(--ds-hairline)] ${SIDEBAR_BG} transition-all duration-200`}>
      {/* Brand row */}
      <div className={`flex items-center justify-between pl-3 ${inAppWebView() ? 'pr-3' : 'pr-1'} pt-3 pb-1`}>
        {/* The mark is Chat Studio's, so it opens Chat's first page: an empty chat. */}
        <StudioBrand place="chat" onHome={onNew} inApp={<span className={`text-[13px] font-semibold tracking-tight ${INK}`}>Chat Studio</span>} />
        <div className="flex shrink-0 items-center">
          <ChatBell />
          <IconButton label="Collapse sidebar" size="sm" onClick={() => setSlimPersist(true)} className={MUTED}>
            <PanelLeftClose className="size-4" />
          </IconButton>
        </div>
      </div>

      {/* Top action rows — quiet icon + label rows, Claude-style. */}
      <div className="px-2 pb-2 pt-1 space-y-px">
        <button onClick={onNew} className={SIDE_ROW}>
          <span className={`w-5 h-5 rounded-full ${ACCENT_BG} text-white flex items-center justify-center shrink-0`}>
            <Plus className="w-3.5 h-3.5" />
          </span>
          <span className={ACCENT_TEXT}>New chat</span>
        </button>
        <button onClick={onOpenSearch} className={SIDE_ROW}>
          <Search className={`w-4 h-4 shrink-0 ${MUTED}`} /> Search
          <kbd className={`ml-auto text-[10px] font-medium ${MUTED} border border-[var(--ds-hairline-soft)] rounded px-1 coarse:hidden`}>⌘K</kbd>
        </button>
        <button onClick={onOpenLibrary} className={view === 'library' ? SIDE_ROW_ACTIVE : SIDE_ROW}>
          <Library className={`w-4 h-4 shrink-0 ${view === 'library' ? ACCENT_TEXT : MUTED}`} /> Library
        </button>
        <button onClick={onOpenDashboards} className={view === 'dashboards' ? SIDE_ROW_ACTIVE : SIDE_ROW}>
          <LayoutDashboard className={`w-4 h-4 shrink-0 ${view === 'dashboards' ? ACCENT_TEXT : MUTED}`} /> Dashboards
        </button>
        <button onClick={onOpenGallery} className={view === 'gallery' ? SIDE_ROW_ACTIVE : SIDE_ROW}>
          <LayoutGrid className={`w-4 h-4 shrink-0 ${view === 'gallery' ? ACCENT_TEXT : MUTED}`} /> Gallery
        </button>
        <button onClick={() => setMoreOpen((v) => !v)} className={SIDE_ROW} aria-expanded={moreOpen}>
          <ChevronDown className={`w-4 h-4 shrink-0 ${MUTED} ${TRANSITION} ${moreOpen ? '' : '-rotate-90'}`} /> More
        </button>
        {moreOpen && (
          <div className="pl-4 space-y-px">
            {isAdmin && (
              <button onClick={onOpenTools} className={SIDE_ROW}>
                <Wrench className={`w-4 h-4 shrink-0 ${MUTED}`} /> Tools
              </button>
            )}
            <button onClick={onNewProject} className={SIDE_ROW}>
              <FolderPlus className={`w-4 h-4 shrink-0 ${MUTED}`} /> Projects
            </button>
            <button onClick={onEditMemory} className={SIDE_ROW}>
              <Settings className={`w-4 h-4 shrink-0 ${MUTED}`} /> Settings
              {hasMemory && <span className={`ml-auto w-1.5 h-1.5 rounded-full ${ACCENT_BG}`} title="Memory on" aria-hidden />}
            </button>
          </div>
        )}
      </div>

      {/* The drawer panel scrolls here (not the page); overscroll-contain stops the
          rubber-band from bleeding into the conversation behind it on phones. */}
      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain [-webkit-overflow-scrolling:touch] px-2 pb-2 space-y-2 border-t border-[var(--ds-hairline-soft)] pt-2">
        {/* Project groups first */}
        {projects.map((project) => (
          <ProjectGroup
            key={project.id}
            project={project}
            sessions={byProject.map.get(project.id) || []}
            collapsed={collapsed.has(project.id)}
            dragOver={dragOver === project.id}
            onToggle={() => toggle(project.id)}
            onEdit={() => onEditProject(project)}
            onDelete={() => onDeleteProject(project.id)}
            onDropSession={dropHandler(project.id)}
            onDragOver={allowDrop(project.id)}
            onDragLeave={() => setDragOver(null)}
            renderSession={renderSession}
          />
        ))}

        {/* Recents — time-bucketed; also the drop target for unfiling a chat. */}
        <div
          onDrop={dropHandler(null)}
          onDragOver={allowDrop('unfiled')}
          onDragLeave={() => setDragOver(null)}
          className={`rounded-lg border ${dragOver === 'unfiled' ? 'border-[var(--ds-accent)] border-dashed bg-[var(--ds-accent-soft)]' : 'border-transparent'} space-y-2 ${TRANSITION}`}
        >
          {byProject.unfiled.length === 0 ? (
            projects.length === 0 && <p className={`text-xs ${MUTED} text-center py-8`}>No chats yet. Start a new one.</p>
          ) : (
            <>
              <div className={`px-2 pt-1 ${LABEL}`}>Recents</div>
              {RECENT_BUCKETS.map((bucket) => {
                const list = recents.get(bucket);
                if (!list || list.length === 0) return null;
                return (
                  <div key={bucket}>
                    <div className={`px-2 py-1 text-[10px] font-medium tracking-wide text-[var(--ds-muted)]`}>{bucket}</div>
                    <div className="space-y-px">{list.map(renderSession)}</div>
                  </div>
                );
              })}
            </>
          )}
        </div>
      </div>

      {/* Footer respects the home-indicator safe area when shown as a mobile drawer. */}
      <div className="px-2 py-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] border-t border-[var(--ds-hairline)]">
        <FooterAccount
          userName={displayName}
          subLine={subLine}
          onEditMemory={onEditMemory}
          onBack={onBack}
        />
      </div>
    </div>
  );
};

export const ChatSidebar = React.memo(ChatSidebarView);
ChatSidebar.displayName = 'ChatSidebar';
