// Where conversation rows render, for the DOM ids they build from a message or card id (dr-dock): '' in the chat pane,
// 'sheet-' in the phone's ask sheet (mobile/shell/DirectorDock.tsx), which shows the same messages while the chat pane
// stays mounted behind it. A row or a card that builds an id from its message or card prefixes it with this scope, so
// the two surfaces never share a DOM id (ReplyMore's fold, a gate's Approve). Its own module, so a card can read it
// without importing MessageItem (which imports the cards).
import React from 'react';

export const MessageIdScope = React.createContext('');
