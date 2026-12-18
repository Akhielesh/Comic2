// The phone header's fit (comic-studio.md § Phone header): the comic's name keeps 96 px at every phone width, and the
// controls give way in one order (the wallet, then Share). The Director is not in a phone's header: it is the Director
// Dock in the thumb zone (dr-dock), so the header is Back · Title · Share · ⋯ at heart.
import { describe, expect, it } from 'vitest';
import { HEADER_TITLE_MIN_PX, phoneHeaderFit, walletWidth, type PhoneHeaderInput } from './headerFit';

const governed = (width: number, figure: string | null = null): PhoneHeaderInput => ({
  width,
  share: true,
  wallet: walletWidth(figure, true),
  usage: true
});
const dollars = (width: number): PhoneHeaderInput => ({ width, share: true, wallet: walletWidth('$12.40', false) });

describe('phoneHeaderFit', () => {
  it('the name keeps 96 px at every phone width, governed or in dollars, crowded or not', () => {
    for (let width = 320; width <= 599; width += 1) {
      const crowded: PhoneHeaderInput = { ...dollars(width), usage: true, history: width >= 480, handmade: width >= 524, keyBalance: width >= 560 };
      for (const input of [governed(width), governed(width, '≈12%'), dollars(width), crowded]) {
        const fit = phoneHeaderFit(input);
        expect(fit.titlePx, `${width} px`).toBeGreaterThanOrEqual(HEADER_TITLE_MIN_PX);
      }
    }
  });

  it('320 px, governed: the wallet moves into ⋯ and Share keeps its place (no Ask in the header any more)', () => {
    expect(phoneHeaderFit(governed(320))).toMatchObject({ walletInMenu: true, shareInMenu: false });
  });

  it('320 px in dollars: the wallet moves, Share keeps its place', () => {
    expect(phoneHeaderFit(dollars(320))).toMatchObject({ walletInMenu: true, shareInMenu: false });
  });

  it('below 360 px the wallet is in ⋯ even where the name would have room beside it', () => {
    expect(phoneHeaderFit({ width: 344, share: true, wallet: walletWidth('$1.20', false) })).toMatchObject({ walletInMenu: true, shareInMenu: false });
    expect(phoneHeaderFit({ width: 360, share: true, wallet: walletWidth('$1.20', false) })).toMatchObject({ walletInMenu: false });
  });

  it('390 and 430 px, governed or in dollars: nothing moves (the header has the room Ask used to take)', () => {
    expect(phoneHeaderFit(governed(390))).toMatchObject({ walletInMenu: false, shareInMenu: false });
    expect(phoneHeaderFit(governed(430, '≈12%'))).toMatchObject({ walletInMenu: false, shareInMenu: false });
    expect(phoneHeaderFit(dollars(430))).toMatchObject({ walletInMenu: false, shareInMenu: false });
  });

  it('a crowded header (History, the Handmade book, the key’s balance, the usage meter) moves the wallet, then Share', () => {
    const crowded = { width: 560, share: true, wallet: walletWidth('$12.40', false), history: true, handmade: true, keyBalance: true } as const;
    expect(phoneHeaderFit(crowded)).toMatchObject({ walletInMenu: false, shareInMenu: false });
    expect(phoneHeaderFit({ ...crowded, usage: true })).toMatchObject({ walletInMenu: true, shareInMenu: false });
    // Narrower with every control: the wallet goes first, then Share, and the name still keeps its 96 px.
    const fuller = phoneHeaderFit({ ...crowded, width: 480, usage: true });
    expect(fuller).toMatchObject({ walletInMenu: true, shareInMenu: true });
    expect(fuller.titlePx).toBeGreaterThanOrEqual(HEADER_TITLE_MIN_PX);
  });

  it('nothing moves where there is room', () => {
    expect(phoneHeaderFit({ width: 599, share: true, wallet: 44 })).toMatchObject({ walletInMenu: false, shareInMenu: false });
  });

  it('walletWidth: icon-only is one 44 px target; a figure widens it', () => {
    expect(walletWidth(null, true)).toBe(44);
    // The icon, a 4 px gap and "≈4%" in the flat family's 6 px padding.
    expect(walletWidth('≈4%', true)).toBe(53);
    expect(walletWidth('$123.45', false)).toBeGreaterThan(44);
  });
});
