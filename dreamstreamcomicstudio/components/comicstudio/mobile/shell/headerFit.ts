// The phone header's fit (comic-studio.md § Phone header): what gives way so the comic's name keeps its room.
//
// A phone header is the panel toggle, the comic's name (the breadcrumb's title field), then the controls: Share, the
// wallet, the usage meter, History and the Handmade book where they show, Ask on the board, and ⋯. At 320–430 px they
// cannot all sit beside a readable name, so the name keeps HEADER_TITLE_MIN_PX and the rest gives way in this order:
//   1. Below ASK_ICON_ONLY_BELOW, Ask is its icon alone (its name, "Ask the Director", stays for screen readers). Below
//      WALLET_IN_MENU_BELOW the wallet is in ⋯ already (the Spending row there is on every phone).
//   2. The wallet moves into ⋯.
//   3. Share moves into ⋯ (a Share row; the sheet itself is unchanged).
//   4. From ASK_ICON_ONLY_BELOW up, Ask drops its word last.
// ⋯'s own grouped rows (KID-1's "How I talk") stay together: rows that move in go above them.
// Widths are the controls' real sizes on touch (44 px targets, 6 px gaps; a figure or a word at 12.5 px), so the fit is
// pure and needs no measuring pass: nothing jumps after the first paint.

import { createContext } from 'react';

/** The comic's name never gets less than this on a phone header (6rem). */
export const HEADER_TITLE_MIN_PX = 96;
/** Below this width the phone board's Ask is icon-only. */
export const ASK_ICON_ONLY_BELOW = 400;
/** Below this width the wallet always lives in ⋯ (its Spending row), whatever else the header shows. */
export const WALLET_IN_MENU_BELOW = 360;

const TARGET_PX = 44;
const GAP_PX = 6;
/** One character of a 12.5 px medium label, rounded up (tabular figures included). */
const CHAR_PX = 7.5;
/** Ask with its word: 14 px padding each side, the 16 px icon, a 6 px gap, the word, a 1 px border each side. */
const askWithWord = (word: string) => Math.ceil(14 + 16 + 6 + word.length * CHAR_PX + 14 + 2);
/** The key's balance pill where a phone header shows it (from 560 px). */
const KEY_BALANCE_PX = 112;

/** The wallet's width: icon-only, or a figure ("$0.42", "≈4%") in the borderless icon family. */
export const walletWidth = (figure: string | null | undefined, withIcon: boolean): number =>
  !figure ? TARGET_PX : Math.max(TARGET_PX, Math.ceil(12 + (withIcon ? 14 + 4 : 0) + figure.length * CHAR_PX));

export interface PhoneHeaderInput {
  width: number;
  /** The Share slot shows (the comic has loaded). */
  share: boolean;
  /** The wallet's width (walletWidth), or false where the header has none. */
  wallet: number | false;
  /** The usage meter (governed, not on an own key). */
  usage?: boolean;
  /** History's and the Handmade book's icons, where their widths show them. */
  history?: boolean;
  handmade?: boolean;
  /** The own key's balance pill (phones from 560 px). */
  keyBalance?: boolean;
  /** Ask on the board: its word ('Ask' or 'Replying'), or false where there is none. */
  ask: 'Ask' | 'Replying' | false;
}

export interface PhoneHeaderFit {
  askIconOnly: boolean;
  walletInMenu: boolean;
  shareInMenu: boolean;
  /** The room the name has once the controls are placed. */
  titlePx: number;
}

type Choice = Omit<PhoneHeaderFit, 'titlePx'>;

/** What the phone header shows, so the comic's name keeps HEADER_TITLE_MIN_PX (see the order above). */
export function phoneHeaderFit(input: PhoneHeaderInput): PhoneHeaderFit {
  const gutter = input.width >= 640 ? 12 : 8;
  // The panel toggle and its gap before the name.
  const room = input.width - 2 * gutter - TARGET_PX - GAP_PX;
  const titleFor = (choice: Choice): number => {
    const widths = [
      input.share && !choice.shareInMenu ? TARGET_PX : 0,
      input.wallet !== false && !choice.walletInMenu ? input.wallet : 0,
      input.usage ? TARGET_PX : 0,
      input.history ? TARGET_PX : 0,
      input.handmade ? TARGET_PX : 0,
      input.keyBalance ? KEY_BALANCE_PX : 0,
      input.ask ? (choice.askIconOnly ? TARGET_PX : askWithWord(input.ask)) : 0,
      TARGET_PX // ⋯
    ].filter((w) => w > 0);
    // Each control has a gap before it: the first one's is the gap after the name.
    return room - widths.reduce((sum, w) => sum + w + GAP_PX, 0);
  };
  const steps: Array<(c: Choice) => Choice> = [
    (c) => ({ ...c, walletInMenu: input.wallet !== false }),
    (c) => ({ ...c, shareInMenu: input.share }),
    (c) => ({ ...c, askIconOnly: !!input.ask })
  ];
  let choice: Choice = {
    askIconOnly: !!input.ask && input.width < ASK_ICON_ONLY_BELOW,
    walletInMenu: input.wallet !== false && input.width < WALLET_IN_MENU_BELOW,
    shareInMenu: false
  };
  for (const step of steps) {
    if (titleFor(choice) >= HEADER_TITLE_MIN_PX) break;
    choice = step(choice);
  }
  return { ...choice, titlePx: titleFor(choice) };
}

/** Header slots read the fit here: the Share slot keeps only its sheet while Share sits in ⋯. */
export const HeaderFitContext = createContext<{ shareInMenu: boolean }>({ shareInMenu: false });
