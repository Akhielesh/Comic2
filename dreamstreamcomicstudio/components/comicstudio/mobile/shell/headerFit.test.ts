// The phone header's fit (comic-studio.md § Phone header): the comic's name keeps 96 px at every phone width, and the
// controls give way in one order (the wallet, then Share). The Director is not in a phone's header: it is the Director
// Dock in the thumb zone (dr-dock), so the header is Back · Title · Share · ⋯ at heart.
import { describe, expect, it } from 'vitest';
import { HEADER_TITLE_MIN_PX, phoneHeaderFit, walletWidth, type PhoneHeaderInput } from './headerFit';

const governed = (width: number): PhoneHeaderInput => ({ width, share: true, wallet: 'allowance', usage: true });
const dollars = (width: number): PhoneHeaderInput => ({ width, share: true, wallet: walletWidth('$12.40') });

describe('phoneHeaderFit', () => {
  it('the name keeps 96 px at every phone width, governed or in dollars, crowded or not', () => {
    for (let width = 320; width <= 599; width += 1) {
      const crowded: PhoneHeaderInput = { ...dollars(width), usage: true, history: width >= 480, handmade: width >= 524, keyBalance: width >= 560 };
      for (const input of [governed(width), dollars(width), crowded]) {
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
    expect(phoneHeaderFit({ width: 344, share: true, wallet: walletWidth('$1.20') })).toMatchObject({ walletInMenu: true, shareInMenu: false });
    expect(phoneHeaderFit({ width: 360, share: true, wallet: walletWidth('$1.20') })).toMatchObject({ walletInMenu: false });
  });

  it('on the allowance the wallet is in ⋯ at every phone width, room or not; in dollars it stays where it fits', () => {
    for (const width of [320, 360, 390, 430, 768]) {
      expect(phoneHeaderFit(governed(width)), `${width} px`).toMatchObject({ walletInMenu: true, shareInMenu: false });
      // Without the usage meter there is room to spare, and it is still in ⋯.
      expect(phoneHeaderFit({ ...governed(width), usage: false })).toMatchObject({ walletInMenu: true, shareInMenu: false });
    }
    expect([320, 390, 430, 768].map((width) => phoneHeaderFit(dollars(width)).walletInMenu)).toEqual([true, false, false, false]);
    // The room it gave up is the comic's name's.
    expect(phoneHeaderFit(governed(390)).titlePx).toBeGreaterThan(phoneHeaderFit({ ...governed(390), wallet: walletWidth('$0.42') }).titlePx);
  });

  it('a crowded header (History, the Handmade book, the key’s balance, the usage meter) moves the wallet, then Share', () => {
    const crowded = { width: 560, share: true, wallet: walletWidth('$12.40'), history: true, handmade: true, keyBalance: true } as const;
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

  it('walletWidth: never under one 44 px target; a long figure widens it', () => {
    expect(walletWidth('$1')).toBe(44);
    expect(walletWidth('$123.45')).toBeGreaterThan(44);
  });
});
