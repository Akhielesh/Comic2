// The line under an answer that found something to keep; an answer that found nothing costs nothing.
import React, { lazy, Suspense, useMemo } from 'react';
import type { ChatTurn } from '../../../services/chatStorage';
import { findsOf } from '../../../services/library/candidates';
import { turnCarriesConnectorData } from '../connectorPrivacy';

const SavedFromAnswer = lazy(() => import('./SavedFromAnswer').then((m) => ({ default: m.SavedFromAnswer })));

export const AnswerFinds: React.FC<{ turn: ChatTurn; chatId?: string }> = ({ turn, chatId }) => {
  const finds = useMemo(() => findsOf({ citations: turn.citations, artifacts: turn.artifacts }), [turn.citations, turn.artifacts]);
  if (!finds.length || !chatId) return null;
  return (
    <Suspense fallback={null}>
      <SavedFromAnswer finds={finds} chatId={chatId} turnId={turn.id} connected={turnCarriesConnectorData(turn)} />
    </Suspense>
  );
};
