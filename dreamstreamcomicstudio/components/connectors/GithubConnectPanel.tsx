// The two ways to link GitHub: its sign-in window, or a token the person makes there, under what linking means. The same
// panel sits in the chat card, the Connectors page and the account page, over the one connect flow in useGithubConnect.

import React, { useId, useRef, useState } from 'react';
import { Check, ExternalLink, Github, KeyRound } from 'lucide-react';
import { GITHUB_TOKEN_FORM_URL } from '../../shared/github';
import type { ConnectionSummary } from '../../services/connectorsApi';
import '../../services/connectorSignIn'; // for `github.connect`, which opens a window inside the click
import { cn } from '../../lib/utils';
import { Button } from '../ds/Button';
import { Field } from '../ds/Field';
import { Input } from '../ds/Input';
import { FOCUS_RING, INK, MUTED, TONE_TEXT, WRAP_TEXT } from '../chat/studioDesign';
import type { GithubConnect } from './useGithubConnect';

const PREVIEW_NOTE = 'This is a preview. In a chat, this button links your GitHub account.';

/** What the person says yes to by linking. The engine holds each line (server/src/connectors/github/contract.ts). */
const LINKING_MEANS: readonly string[] = [
  'The agent can then read every repository this account can see. It asks before it changes or runs anything in one.',
  'It asks every time before it creates a repository, merges, opens an issue or changes a workflow file.',
  'It never deletes a repository.'
];

export const GithubPoints: React.FC<{ items: readonly React.ReactNode[] }> = ({ items }) => (
  <ul className="space-y-1.5 text-[13px] leading-5">
    {items.map((item, i) => (
      <li key={i} className="flex min-w-0 items-start gap-2">
        <Check aria-hidden="true" className="mt-[3px] size-3.5 shrink-0 text-[var(--ds-muted)]" />
        <span className={cn('flex-1', WRAP_TEXT, INK)}>{item}</span>
      </li>
    ))}
  </ul>
);

interface Props {
  github: GithubConnect;
  /** The account is linked. */
  onConnected?: (connection: ConnectionSummary) => void;
  /** Show it as it is, but do nothing real (the Gallery). */
  preview?: boolean;
  /** Under a request that already lists what its own button allows: only what linking itself adds. */
  brief?: boolean;
  /** The words on the sign-in button. */
  label?: string;
}

export const GithubConnectPanel: React.FC<Props> = ({ github, onConnected, preview = false, brief = false, label = 'Connect GitHub' }) => {
  const { link, oauthReady, busy, error, notice } = github;
  const [tokenOpen, setTokenOpen] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  // Not React state: what is typed here is read once, on the way out, and the field is emptied with it.
  const field = useRef<HTMLInputElement>(null);
  const formId = useId();

  const windowWay = preview || oauthReady;
  const showForm = tokenOpen || !windowWay;

  const signIn = () => {
    if (preview) return setNote(PREVIEW_NOTE);
    setNote(null);
    void github.connect().then((connection) => connection && onConnected?.(connection));
  };
  const sendToken = (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const token = field.current?.value.trim() ?? '';
    if (field.current) field.current.value = '';
    if (preview) return setNote(PREVIEW_NOTE);
    if (!token) {
      setNote('Paste the token first.');
      field.current?.focus();
      return;
    }
    setNote(null);
    void github.connectWithToken(token).then((connection) => {
      if (connection) onConnected?.(connection);
      else field.current?.focus();
    });
  };

  if (!preview && link.state === 'checking') {
    return (
      <p role="status" className={cn('text-[13px] leading-5', MUTED)}>
        Checking your GitHub connection…
      </p>
    );
  }
  if (!preview && link.state === 'unavailable') {
    return <p className={cn('text-[13px] leading-5', MUTED)}>GitHub cannot be connected on this server yet.</p>;
  }
  if (!preview && link.state === 'unknown') {
    return (
      <div className="flex flex-wrap items-center gap-2 text-[13px] leading-5">
        <span role="alert" className={cn('flex-1 basis-40', WRAP_TEXT, TONE_TEXT.danger)}>
          Couldn’t check your GitHub connection.
        </span>
        <Button size="sm" variant="outline" onClick={() => void github.refresh()}>
          Try again
        </Button>
      </div>
    );
  }

  return (
    <div data-github-connect="" className="min-w-0 space-y-3">
      <GithubPoints items={brief ? LINKING_MEANS.slice(0, 1) : LINKING_MEANS} />
      {windowWay && (
        <div className="flex flex-wrap items-center gap-2">
          <Button onClick={signIn} loading={busy === 'window'} disabled={busy === 'token'}>
            <Github aria-hidden="true" />
            {label}
          </Button>
          <Button variant="ghost" aria-expanded={showForm} aria-controls={formId} onClick={() => setTokenOpen((open) => !open)} disabled={!!busy}>
            <KeyRound aria-hidden="true" />
            Use a token instead
          </Button>
        </div>
      )}
      {busy === 'window' && (
        <div role="status" className={cn('flex flex-wrap items-center gap-2 text-[13px] leading-5', MUTED)}>
          <span className={cn('flex-1 basis-40', WRAP_TEXT)}>Finish signing in to GitHub in the window that opened.</span>
          <Button size="sm" variant="outline" onClick={github.cancel}>
            Stop waiting
          </Button>
        </div>
      )}
      {showForm && busy !== 'window' && (
        <form id={formId} onSubmit={sendToken} autoComplete="off" className="min-w-0 space-y-2.5">
          <p className={cn('text-[13px] leading-5', WRAP_TEXT, INK)}>
            <a
              href={GITHUB_TOKEN_FORM_URL}
              target="_blank"
              rel="noopener noreferrer"
              className={`inline-flex items-center gap-1 font-medium underline underline-offset-2 coarse:min-h-11 ${FOCUS_RING}`}
            >
              Create a token on GitHub <ExternalLink aria-hidden="true" className="size-3.5" />
            </a>
            <span className={cn('block', MUTED)}>
              Its form opens filled in. Under Repository access choose “All repositories”: a token for only some of them cannot create new ones. It works for 90 days, then you
              make a new one.
            </span>
          </p>
          <p className={cn('text-[13px] leading-5', WRAP_TEXT, MUTED)}>GitHub’s permission for creating repositories also covers deleting them. DreamStream never does that.</p>
          <Field label="GitHub token" description="Kept encrypted on the server and never shown again. You can disconnect at any time.">
            <Input
              ref={field}
              type="password"
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              data-1p-ignore=""
              data-lpignore="true"
              placeholder="Paste the token"
            />
          </Field>
          <Button type="submit" variant={windowWay ? 'outline' : 'default'} loading={busy === 'token'}>
            Connect with this token
          </Button>
        </form>
      )}
      {(note || notice) && (
        <p role="status" className={cn('text-[13px] leading-5', WRAP_TEXT, MUTED)}>
          {note || notice}
        </p>
      )}
      {error && (
        <p role="alert" className={cn('text-[13px] leading-5', WRAP_TEXT, TONE_TEXT.danger)}>
          {error}
        </p>
      )}
    </div>
  );
};
