/**
 * A screen kept in memory while another one is shown (App keeps Images, with its private pictures and prompt, during a
 * trip to Settings). `KeptView` takes it off the page and out of reach: not drawn, not focusable, silent to a screen
 * reader. What it holds reads `useViewActive()` to pause: no request, no clock, no listener while it is away, and every
 * ds overlay left open in it closes (overlayLayer.ts useOpenState), so what Back would do is always about the screen
 * the person sees.
 *
 * Never for the comic studio: its header must leave the page with it (the iPhone app reads `header[data-header]`).
 */
import React, { createContext, useContext } from 'react';

const ViewActive = /* @__PURE__ */ createContext(true);

/** Whether the screen this is part of is the one shown. True outside a kept screen. */
export const useViewActive = (): boolean => useContext(ViewActive);

export function KeptView({ active, children }: { active: boolean; children: React.ReactNode }) {
  return (
    <div data-kept-view={active ? 'shown' : 'away'} hidden={!active} inert={!active}>
      <ViewActive.Provider value={active}>{children}</ViewActive.Provider>
    </div>
  );
}
