// What was asked in the reader while an answer is still being written: it waits here, in the chat it goes to, and can be
// taken back into the message box.
import React, { Fragment, useSyncExternalStore } from 'react';
import { askHint } from '../../../services/reader/askAbout';
import { waitingAsks, type WaitingAsk } from '../../../services/reader/waitingAsks';
import { HelpNow } from '../HelpNow';
import { WaitingLine } from './WaitingLine';

/** What it is about, in words: "Page 12". */
const aboutOf = ({ ask }: WaitingAsk): string => {
  const about = ask.attachments[0];
  return about?.file ? askHint(about.file) : (about?.library?.label ?? '');
};

export const WaitingAsks: React.FC<{ chatId: string }> = ({ chatId }) => {
  const all = useSyncExternalStore(waitingAsks.subscribe, waitingAsks.now, waitingAsks.now);
  return all
    .filter((w) => w.chatId === chatId)
    .map((w, i) => (
      <Fragment key={w.turnId}>
        <HelpNow text={w.ask.text} className="mb-1" />
        <WaitingLine until={i ? 'Sends after that' : 'Sends when this finishes'} text={[w.ask.text, aboutOf(w)].filter(Boolean).join(' · ')} onTakeBack={() => waitingAsks.giveBack(w)} />
      </Fragment>
    ));
};
