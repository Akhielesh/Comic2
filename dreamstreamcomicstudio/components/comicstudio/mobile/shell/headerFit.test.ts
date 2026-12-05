// The phone header's fit (comic-studio.md § Phone header): the comic's name keeps 96 px at every phone width, and the
// controls give way in one order (Ask's word below 400 px, then the wallet, then Share, then Ask's word above 400 px).
import { describe, expect, it } from 'vitest';
import { ASK_ICON_ONLY_BELOW, HEADER_TITLE_MIN_PX, phoneHeaderFit, walletWidth, type PhoneHeaderInput } from './headerFit';

const governed = (width: number, ask: PhoneHeaderInput['ask'], figure: string | null = null): PhoneHeaderInput => ({
  width,
  share: true,
  wallet: walletWidth(figure, true),
  usage: true,
  ask
});
const dollars = (width: number, ask: PhoneHeaderInput['ask']): PhoneHeaderInput => ({ width, share: true, wallet: walletWidth('$12.40', false), ask });

describe('phoneHeaderFit', () => {
  it('the name keeps 96 px at every phone width, governed or in dollars, on the board or in the chat', () => {
    for (let width = 320; width <= 599; width += 1) {
      for (const input of [governed(width, 'Ask'), governed(width, 'Replying', '≈12%'), governed(width, false), dollars(width, 'Ask'), dollars(width, false)]) {
        const fit = phoneHeaderFit(input);
        expect(fit.titlePx, `${width} px`).toBeGreaterThanOrEqual(HEADER_TITLE_MIN_PX);
      }
    }
  });

  it('below 400 px the board’s Ask is its icon, whatever the room', () => {
    expect(phoneHeaderFit({ width: 399, share: false, wallet: false, ask: 'Ask' }).askIconOnly).toBe(true);
    expect(phoneHeaderFit({ width: ASK_ICON_ONLY_BELOW, share: false, wallet: false, ask: 'Ask' }).askIconOnly).toBe(false);
    // No Ask (the chat view): nothing to shorten.
    expect(phoneHeaderFit(governed(320, false)).askIconOnly).toBe(false);
  });

  it('320 px, governed, on the board: the wallet, then Share, move into ⋯', () => {
    expect(phoneHeaderFit(governed(320, 'Ask'))).toMatchObject({ askIconOnly: true, walletInMenu: true, shareInMenu: true });
  });

  it('320 px in dollars: the wallet moves, Share keeps its place', () => {
    expect(phoneHeaderFit(dollars(320, 'Ask'))).toMatchObject({ askIconOnly: true, walletInMenu: true, shareInMenu: false });
  });

  it('below 360 px the wallet is in ⋯ even where the name would have room beside it', () => {
    expect(phoneHeaderFit({ width: 344, share: true, wallet: walletWidth('$1.20', false), ask: false })).toMatchObject({ walletInMenu: true, shareInMenu: false });
    expect(phoneHeaderFit({ width: 360, share: true, wallet: walletWidth('$1.20', false), ask: false })).toMatchObject({ walletInMenu: false });
  });

  it('390 px, governed: on the board only the wallet moves; in the chat (no Ask) nothing does', () => {
    expect(phoneHeaderFit(governed(390, 'Ask'))).toMatchObject({ askIconOnly: true, walletInMenu: true, shareInMenu: false });
    expect(phoneHeaderFit(governed(390, false))).toMatchObject({ walletInMenu: false, shareInMenu: false });
  });

  it('430 px: Ask keeps its word, the wallet moves first', () => {
    expect(phoneHeaderFit(governed(430, 'Ask'))).toMatchObject({ askIconOnly: false, walletInMenu: true, shareInMenu: false });
    expect(phoneHeaderFit(dollars(430, 'Ask'))).toMatchObject({ askIconOnly: false, walletInMenu: false, shareInMenu: false });
  });

  it('a crowded wide phone (History, the Handmade book, the key’s balance) moves the wallet and Share before Ask’s word', () => {
    const crowded = { width: 560, share: true, wallet: walletWidth('$12.40', false), history: true, handmade: true, keyBalance: true, ask: 'Replying' } as const;
    expect(phoneHeaderFit(crowded)).toMatchObject({ walletInMenu: true, shareInMenu: true, askIconOnly: false });
    // One more control and Ask gives its word too.
    const fuller = phoneHeaderFit({ ...crowded, usage: true });
    expect(fuller).toMatchObject({ walletInMenu: true, shareInMenu: true, askIconOnly: true });
    expect(fuller.titlePx).toBeGreaterThanOrEqual(HEADER_TITLE_MIN_PX);
  });

  it('nothing moves where there is room', () => {
    expect(phoneHeaderFit({ width: 599, share: true, wallet: 44, ask: 'Ask' })).toMatchObject({ askIconOnly: false, walletInMenu: false, shareInMenu: false });
  });

  it('walletWidth: icon-only is one 44 px target; a figure widens it', () => {
    expect(walletWidth(null, true)).toBe(44);
    // The icon, a 4 px gap and "≈4%" in the flat family's 6 px padding.
    expect(walletWidth('≈4%', true)).toBe(53);
    expect(walletWidth('$123.45', false)).toBeGreaterThan(44);
  });
});
