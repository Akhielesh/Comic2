// Settings › Profile, typed and not saved yet: leaving Settings and coming back in the same visit finds it again.
//
// A name, a phone number and a date of birth are personal, so the draft is held in this page's memory only: never in
// localStorage, sessionStorage or the address (the message boxes' drafts and New comic keep theirs in this tab's
// storage). A reload or a closed page ends it.
//
// Per account, only the fields the person changed. Every other field shows what the account has now, so a value that
// was saved elsewhere meanwhile is never covered by an old copy. A field leaves the draft when its save lands (also when
// the form has closed meanwhile), when it is typed back to the saved value, and on Discard. A sign-out or another
// account drops everything (sessionIdentity.forgetOtherIdentities, which App calls when the identity settles). A photo
// still uploading at a Discard, a sign-out or an account switch goes with the rest: it is not kept when it finishes.

import { useCallback, useEffect, useState } from 'react';
import { onForgetOtherIdentities } from '../../services/sessionIdentity';

export interface ProfileFields {
  username: string;
  displayName: string;
  phoneNumber: string;
  dob: string;
  /** The uploaded photo's address: the file is stored on upload, and the account shows it once the profile is saved. */
  avatarUrl: string;
}

export type ProfileEdits = Partial<ProfileFields>;

const BLANK: ProfileFields = { username: '', displayName: '', phoneNumber: '', dob: '', avatarUrl: '' };
const NO_EDITS: ProfileEdits = {};
const keysOf = (fields: ProfileEdits) => Object.keys(fields) as Array<keyof ProfileFields>;

const drafts = new Map<string, ProfileEdits>();
/** Told when an account's draft changes; `saved` carries the values a save has just stored. */
const listeners = new Set<(owner: string, saved?: ProfileEdits) => void>();
/** Set by the identity sweep: nothing is kept for anyone else. */
let activeOwner: string | undefined;
/** Counts the times drafts were dropped (a Discard, a sign-out, another account), so a late answer can tell. */
let dropped = 0;

const readDraft = (owner: string): ProfileEdits => drafts.get(owner) ?? NO_EDITS;

const writeDraft = (owner: string, next: ProfileEdits, saved?: ProfileEdits): void => {
  if (activeOwner !== undefined && owner !== activeOwner) return;
  if (keysOf(next).length) drafts.set(owner, next);
  else drafts.delete(owner);
  listeners.forEach((listener) => listener(owner, saved));
};

onForgetOtherIdentities((keep) => {
  if (keep !== activeOwner) dropped += 1;
  activeOwner = keep;
  for (const owner of [...drafts.keys()]) {
    if (owner === keep) continue;
    drafts.delete(owner);
    listeners.forEach((listener) => listener(owner));
  }
});

/** Test-only: forget every draft (module memory outlives a test's renders; tests/setup.ts calls this). */
const resetForTests = (): void => {
  drafts.clear();
  activeOwner = undefined;
};
if (import.meta.env.MODE === 'test') {
  (globalThis as { __resetProfileDraftsForTests?: () => void }).__resetProfileDraftsForTests = resetForTests;
}

export interface ProfileForm {
  /** What the fields show: the account's saved values under the person's own changes. */
  values: ProfileFields;
  /** What the account has, as last read or saved. */
  saved: ProfileFields;
  /** Something on screen is not saved. */
  unsaved: boolean;
  /** The account's values, as read. */
  load: (fields: ProfileEdits) => void;
  /** The person changed these fields. */
  edit: (fields: ProfileEdits) => void;
  /** `edit` for something that finishes later (an upload): call this as it starts. The result does nothing once the draft was dropped meanwhile. */
  editLater: () => (fields: ProfileEdits) => void;
  /** `saved` is stored now. A field changed again since it was `sent` stays in the draft. */
  settle: (sent: ProfileFields, saved: ProfileEdits) => void;
  /** Back to the saved values. */
  discard: () => void;
}

interface FormState {
  owner: string;
  saved: ProfileFields;
  edits: ProfileEdits;
}

/** The profile form of one account (`owner`: sessionIdentity.identityKey). */
export function useProfileForm(owner: string): ProfileForm {
  const [form, setForm] = useState<FormState>(() => ({ owner, saved: BLANK, edits: readDraft(owner) }));
  // Another account in the same mounted form: nothing of the first one's stays, not even for a frame.
  const current: FormState = form.owner === owner ? form : { owner, saved: BLANK, edits: readDraft(owner) };
  if (current !== form) setForm(current);

  useEffect(() => {
    // The saved values and the draft change in one state, so a save never shows the old value for a frame. A save that
    // was sent before the person left also lands here, in the form they came back to.
    const onChange = (changed: string, saved?: ProfileEdits) => {
      if (changed !== owner) return;
      setForm((now) => (now.owner === owner ? { owner, saved: { ...now.saved, ...saved }, edits: readDraft(owner) } : now));
    };
    listeners.add(onChange);
    return () => {
      listeners.delete(onChange);
    };
  }, [owner]);

  const load = useCallback(
    (fields: ProfileEdits) => setForm((now) => (now.owner === owner ? { ...now, saved: { ...now.saved, ...fields } } : now)),
    [owner]
  );

  const { saved, edits } = current;
  const edit = (fields: ProfileEdits) => {
    const next = { ...readDraft(owner), ...fields };
    for (const key of keysOf(fields)) if (next[key] === saved[key]) delete next[key];
    writeDraft(owner, next);
  };
  return {
    values: { ...saved, ...edits },
    saved,
    unsaved: keysOf(edits).some((key) => edits[key] !== saved[key]),
    load,
    edit,
    editLater: () => {
      const started = dropped;
      return (fields) => {
        if (dropped === started) edit(fields);
      };
    },
    settle: (sent, stored) => {
      const next = { ...readDraft(owner) };
      for (const key of keysOf(stored)) if (next[key] === sent[key]) delete next[key];
      writeDraft(owner, next, stored);
    },
    discard: () => {
      dropped += 1;
      writeDraft(owner, NO_EDITS);
    }
  };
}
