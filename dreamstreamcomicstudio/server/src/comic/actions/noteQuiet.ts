// "Not now" and "Don't mention again" on the Director's NOTICED line (dr-eye; shared/comic/noticed.ts). Free: the
// answer merges into the comic's settings.notes on the server (noteQuiet.ts), so a chip tapped late never undoes an
// answer given since, and every device and the next Director turn read it. Nothing is spent and no Director turn runs.

import type { StudioAction } from '../../../../shared/comic/ops.js';
import { HASH_RE_SOURCE, noteKeyOf, withMuted, withSnoozed } from '../../../../shared/comic/noteQuiet.js';
import type { ActionHandler } from '../extensions.js';
import type { StartedAction } from '../jobs.js';
import { StudioError } from '../types.js';

type NoteQuietAction = Extract<StudioAction, { type: 'note_quiet' }>;

const HASH_RE = new RegExp(HASH_RE_SOURCE);

export const NOTE_QUIET_ACTIONS: ActionHandler[] = [
  {
    type: 'note_quiet',
    spend: false,
    async run(ctx, action): Promise<StartedAction> {
      const a = action as NoteQuietAction;
      const key = noteKeyOf(a.key);
      const how = a.how === 'mute' ? 'mute' : a.how === 'snooze' ? 'snooze' : undefined;
      const hash = typeof a.hash === 'string' && HASH_RE.test(a.hash) ? a.hash : undefined;
      if (!key || !how || (how === 'snooze' && !hash)) throw new StudioError('BAD_REQUEST', 'That note could not be read. Nothing was changed.', { status: 400 });
      const quiet = ctx.session.doc.settings.notes;
      const already = how === 'mute' ? !!quiet?.muted?.includes(key) : quiet?.snoozed?.[key] === hash;
      if (!already) {
        const notes = how === 'mute' ? withMuted(quiet, key) : withSnoozed(quiet, key, hash!);
        ctx.session.commit([{ op: 'settings', patch: { notes } }], { origin: 'user', label: how === 'mute' ? "Don't mention again" : 'Not now' });
      }
      return {
        outcome: { status: 'done', message: how === 'mute' ? "The Director won't mention that again. Nothing was spent." : 'The Director will wait until that changes. Nothing was spent.' },
        done: Promise.resolve()
      };
    }
  }
];
