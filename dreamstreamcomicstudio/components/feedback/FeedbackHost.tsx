// Brings the feedback panel after the page has drawn: nobody writes feedback in the first second, and the panel is a
// good part of what a first visit would otherwise wait for. A press that comes before it is kept and answered.
import React, { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { lazyImportWithRetry } from '../../services/lazyImportWithRetry';
import { FEEDBACK_REPORT_EVENT } from '../../services/openFeedbackReport';
import { ErrorBoundary } from '../ds/ErrorBoundary';
import { toast } from '../ds/Toast';
import type { FeedbackWidgetProps } from './FeedbackWidget';

const ask = () => lazyImportWithRetry(() => import('./FeedbackWidget').then((m) => ({ default: m.FeedbackWidget })));
const first = ask();

export const FeedbackHost: React.FC<Omit<FeedbackWidgetProps, 'onReady'>> = (props) => {
  const [Widget, setWidget] = useState(() => first);
  const state = useRef<'coming' | 'here' | 'failed'>('coming');
  const pressed = useRef<CustomEvent | null>(null);

  useEffect(() => {
    const keep = (event: Event) => {
      if (state.current === 'here') return;
      pressed.current = event as CustomEvent;
      if (state.current !== 'failed') return;
      state.current = 'coming';
      setWidget(ask());
    };
    window.addEventListener(FEEDBACK_REPORT_EVENT, keep);
    return () => window.removeEventListener(FEEDBACK_REPORT_EVENT, keep);
  }, []);

  const ready = useCallback(() => {
    state.current = 'here';
    const event = pressed.current;
    pressed.current = null;
    if (event) window.dispatchEvent(new CustomEvent(event.type, { detail: event.detail }));
  }, []);

  const failed = () => {
    // A panel that broke while it was open is not one that never came, but the next press brings either back.
    state.current = 'failed';
    if (pressed.current) toast({ title: 'The feedback form did not load', message: 'Check your connection and try again.', tone: 'error' });
    pressed.current = null;
  };

  return (
    <ErrorBoundary fallback={null} onError={failed} resetKeys={[Widget]}>
      <Suspense fallback={null}>
        <Widget {...props} onReady={ready} />
      </Suspense>
    </ErrorBoundary>
  );
};
