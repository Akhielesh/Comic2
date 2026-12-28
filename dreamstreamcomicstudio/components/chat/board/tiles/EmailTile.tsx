import React from 'react';
import type { EmailComposeArtifact, EmailInboxArtifact, EmailMessage } from '../../../../apiTypes';
import type { BoardTile, TileSize } from '../../../../shared/board/types';
import { fetchConnections } from '../../../../services/connectorsApi';
import { fetchEmails } from '../../../../services/emailApi';
import { EmailCompose } from '../../artifacts/EmailCompose';
import { EmailTerminal } from '../../artifacts/EmailTerminal';
import { TileLoading, TileNotice, TilePad } from './TileState';
import { useConnected } from './useConnected';

const MAX = 25;
// The Primary tab only: promotions and social would bury the mail that matters.
const PRIMARY = 'category:primary';

const loadInbox = async (box: 'inbox' | 'unread'): Promise<EmailInboxArtifact | null> => {
  const accounts = (await fetchConnections()).filter((c) => c.connectorId === 'gmail' && (c.status === 'connected' || c.status === 'syncing'));
  if (!accounts.length) return null;
  if (accounts.length === 1) {
    const [one] = accounts;
    const page = await fetchEmails(one.id, { box, q: PRIMARY, max: MAX });
    return { box, category: 'primary', connectionId: one.id, account: one.accountIdentifier, accountLabel: one.accountLabel, emails: page.emails, nextCursor: page.nextCursor };
  }
  const pages = await Promise.allSettled(
    accounts.map(async (a): Promise<EmailMessage[]> => (await fetchEmails(a.id, { box, q: PRIMARY, max: MAX })).emails.map((e) => ({ ...e, connectionId: a.id, account: a.accountIdentifier })))
  );
  const failed = pages.filter((p): p is PromiseRejectedResult => p.status === 'rejected');
  if (failed.length === pages.length) throw failed[0].reason;
  return {
    box,
    category: 'primary',
    aggregated: true,
    accounts: accounts.map((a) => ({ connectionId: a.id, account: a.accountIdentifier, label: a.accountLabel })),
    connectionId: accounts[0].id,
    account: '',
    // Says so when an account is missing, so the list never looks complete when it is not.
    accountLabel: failed.length ? `${accounts.length - failed.length} of ${accounts.length} accounts` : `${accounts.length} accounts`,
    emails: pages.flatMap((p) => (p.status === 'fulfilled' ? p.value : [])).sort((a, b) => (b.date || '').localeCompare(a.date || '')),
    nextCursor: null
  };
};

export const EmailTile: React.FC<{ tile: BoardTile; size: TileSize; round: number; onConnect: () => void; frame: (card: React.ReactNode) => React.ReactNode }> = ({ tile, size, round, onConnect, frame }) => {
  const box = tile.args.box === 'unread' ? 'unread' : 'inbox';
  const { state, reload } = useConnected(() => loadInbox(box), `${box}:${round}`);
  if (state.phase === 'loading') return <TilePad><TileLoading words={box === 'unread' ? 'Getting your unread mail' : 'Getting your inbox'} size={size} since={state.since} /></TilePad>;
  if (state.phase === 'disconnected')
    return <TilePad><TileNotice title="Your mail is not connected" text="Connect Gmail to see it here. DreamStream can only read it." actions={[{ label: 'Connect', onClick: onConnect, primary: true }]} /></TilePad>;
  if (state.phase === 'failed') return <TilePad><TileNotice tone="alert" title="Could not load your mail" text={state.failure.text} actions={[{ label: 'Retry', onClick: reload }]} /></TilePad>;
  return <>{frame(<EmailTerminal key={`${state.data.connectionId}:${state.data.box}`} data={state.data} />)}</>;
};

export const EmailComposeTile: React.FC<{ tile: BoardTile }> = ({ tile }) => {
  const to = typeof tile.args.to === 'string' ? tile.args.to : '';
  const subject = typeof tile.args.subject === 'string' ? tile.args.subject : '';
  const data: EmailComposeArtifact = {
    to,
    subject,
    gmailUrl: `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(to)}&su=${encodeURIComponent(subject)}`,
    mailto: `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(subject)}`
  };
  // The form takes its first values once, so an edited tile starts a new one.
  return <EmailCompose key={`${to}|${subject}`} data={data} />;
};
