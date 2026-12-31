/**
 * What the studio menu needs from App, filled in once: the place that is open, who is looking, and App's own way to a
 * view, to the home page and to sign-in. Every header reads it from here, so none of them carries navigation props.
 * Without a provider (the QA harness, a lone component) the menu still works: its rows are plain links.
 */
import React, { createContext, useContext } from 'react';
import type { PlaceId } from './places';

export interface StudioNavValue {
  /** The place that is open; null where none is (the home page, Settings, the legal pages on the main site). */
  current: PlaceId | null;
  signedIn: boolean;
  /** Staff are never limited to some studios. */
  staff: boolean;
  /** Switch to an App view; null: follow the row's address instead. */
  open: ((view: string) => void) | null;
  goHome: () => void;
  signIn: () => void;
  /** Any App view by name, with what it is about (a comic, a person): where a notification leads. */
  navigate?: (view: string, id?: string) => void;
}

const FALLBACK: StudioNavValue = {
  current: null,
  signedIn: false,
  staff: false,
  open: null,
  goHome: () => window.location.assign('/'),
  signIn: () => window.location.assign('/?view=auth')
};

const StudioNavContext = createContext<StudioNavValue>(FALLBACK);

export const StudioNavProvider: React.FC<{ value: StudioNavValue; children: React.ReactNode }> = ({ value, children }) => (
  <StudioNavContext.Provider value={value}>{children}</StudioNavContext.Provider>
);

export const useStudioNav = (): StudioNavValue => useContext(StudioNavContext);
