// What the search box (Command K) can do besides finding a chat. An action opens something or changes how the app looks;
// anything that spends or saves work opens its own confirmation, never runs from here.

import { BookOpen, Download, Home, Images, LayoutDashboard, LayoutGrid, Mic, Monitor, Moon, Settings, SquarePen, Sun, Wand2, type LucideIcon } from 'lucide-react';
import type { ThemePreference } from '../../services/theme';

export interface NamedThing {
  id: string;
  name: string;
}

/** What the open chat screen offers. An action whose step is missing here is not listed. */
export interface CommandContext {
  newChat: () => void;
  talk?: () => void;
  chooseModel: () => void;
  exportChat?: () => void;
  openView: (view: 'home' | 'library' | 'dashboards' | 'gallery') => void;
  openSettings: () => void;
  openBoard: (id: string) => void;
  openComic: (id: string) => void;
  setTheme: (theme: ThemePreference) => void;
  theme: ThemePreference;
  boards: readonly NamedThing[];
  comics: readonly NamedThing[];
}

export type CommandGroup = 'Actions' | 'Go to' | 'Boards' | 'Comics';

export interface CommandAction {
  id: string;
  group: CommandGroup;
  label: string;
  /** Other words someone may type for it. */
  keywords: string;
  Icon: LucideIcon;
  run: (ctx: CommandContext) => void;
  /** Whether it applies now (default: always). */
  when?: (ctx: CommandContext) => boolean;
  /** Listed before anything is typed. */
  upFront?: boolean;
}

const STANDING: readonly CommandAction[] = [
  { id: 'new-chat', group: 'Actions', label: 'New chat', keywords: 'start fresh conversation ask', Icon: SquarePen, run: (c) => c.newChat(), upFront: true },
  { id: 'talk', group: 'Actions', label: 'Talk by voice', keywords: 'speak microphone dictate voice', Icon: Mic, run: (c) => c.talk?.(), when: (c) => Boolean(c.talk), upFront: true },
  { id: 'model', group: 'Actions', label: 'Change model', keywords: 'switch model auto picker provider', Icon: Wand2, run: (c) => c.chooseModel(), upFront: true },
  { id: 'export', group: 'Actions', label: 'Save this chat as a file', keywords: 'export download markdown copy keep', Icon: Download, run: (c) => c.exportChat?.(), when: (c) => Boolean(c.exportChat) },
  { id: 'theme-light', group: 'Actions', label: 'Light theme', keywords: 'theme appearance bright day', Icon: Sun, run: (c) => c.setTheme('light'), when: (c) => c.theme !== 'light' },
  { id: 'theme-dark', group: 'Actions', label: 'Dark theme', keywords: 'theme appearance night', Icon: Moon, run: (c) => c.setTheme('dark'), when: (c) => c.theme !== 'dark' },
  { id: 'theme-system', group: 'Actions', label: 'Match the device theme', keywords: 'theme appearance system automatic', Icon: Monitor, run: (c) => c.setTheme('system'), when: (c) => c.theme !== 'system' },
  { id: 'home', group: 'Go to', label: 'Home', keywords: 'start landing', Icon: Home, run: (c) => c.openView('home'), upFront: true },
  { id: 'dashboards', group: 'Go to', label: 'Dashboards', keywords: 'boards charts pulse', Icon: LayoutDashboard, run: (c) => c.openView('dashboards'), upFront: true },
  { id: 'library', group: 'Go to', label: 'Library', keywords: 'files images uploads media', Icon: Images, run: (c) => c.openView('library'), upFront: true },
  { id: 'gallery', group: 'Go to', label: 'Gallery', keywords: 'widgets cards examples samples what can it do', Icon: LayoutGrid, run: (c) => c.openView('gallery'), upFront: true },
  { id: 'settings', group: 'Go to', label: 'Settings', keywords: 'preferences memory agents tools keys', Icon: Settings, run: (c) => c.openSettings(), upFront: true }
];

export const commandActions = (ctx: CommandContext): CommandAction[] => [
  ...STANDING.filter((a) => a.when?.(ctx) ?? true),
  ...ctx.boards.map((b): CommandAction => ({ id: `board:${b.id}`, group: 'Boards', label: b.name, keywords: 'board dashboard', Icon: LayoutDashboard, run: (c) => c.openBoard(b.id) })),
  ...ctx.comics.map((p): CommandAction => ({ id: `comic:${p.id}`, group: 'Comics', label: p.name, keywords: 'comic story book', Icon: BookOpen, run: (c) => c.openComic(p.id) }))
];

/** How well `q` (lower case) fits: the name's start, then a word's start in it, then anywhere in it, then other words. 0: not at all. */
export const matchRank = (q: string, name: string, other = ''): number => {
  if (!q) return 1;
  const n = name.toLowerCase();
  if (n.startsWith(q)) return 4;
  if (n.includes(` ${q}`)) return 3;
  if (n.includes(q)) return 2;
  return other.toLowerCase().includes(q) ? 1 : 0;
};
