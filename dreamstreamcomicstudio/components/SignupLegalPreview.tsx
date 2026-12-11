import React, { useRef, useState } from 'react';
import { Dialog, DialogContent, DialogTitle } from './ds/Dialog';
import { ErrorState } from './ds/ErrorState';
import { LoadingState } from './ds/LoadingState';

type LegalDocument = 'terms' | 'privacy';

/**
 * The two documents load when the preview needs them: when the pointer or focus reaches a link, else when it opens.
 * This sign-up form's own chunk is small (AuthPage loads GoogleAccountProfile as a provider sign-in gets under way),
 * and the documents' full text is several kilobytes that almost no visitor reads here, so it stays in the documents'
 * own chunks, the ones the /?view=terms and /?view=privacy pages already load. A plain import, never lazyImportWithRetry: its one-time reload on
 * a failed chunk would throw away the form the person is filling in. A failure says so and offers the page in a new tab.
 */
const LOADERS: Record<LegalDocument, () => Promise<React.ComponentType>> = {
  terms: () => import('./TermsOfService').then((module) => module.TermsOfService),
  privacy: () => import('./PrivacyPolicy').then((module) => module.PrivacyPolicy)
};
const TITLES: Record<LegalDocument, string> = { terms: 'Terms and Conditions', privacy: 'Privacy Policy' };

export function SignupLegalPreview() {
  const [document, setDocument] = useState<LegalDocument | null>(null);
  const [loaded, setLoaded] = useState<Partial<Record<LegalDocument, React.ComponentType>>>({});
  const [failed, setFailed] = useState<Partial<Record<LegalDocument, true>>>({});
  const pending = useRef<Partial<Record<LegalDocument, Promise<void>>>>({});
  const opener = useRef<HTMLAnchorElement>(null);
  function load(page: LegalDocument) {
    if (loaded[page] || pending.current[page]) return;
    setFailed((previous) => ({ ...previous, [page]: undefined }));
    pending.current[page] = LOADERS[page]().then(
      (Page) => setLoaded((previous) => ({ ...previous, [page]: Page })),
      () => setFailed((previous) => ({ ...previous, [page]: true }))
    ).finally(() => {
      delete pending.current[page];
    });
  }
  function show(event: React.MouseEvent<HTMLAnchorElement>, page: LegalDocument) {
    if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
    event.preventDefault();
    opener.current = event.currentTarget;
    load(page);
    setDocument(page);
  }
  const link = (page: LegalDocument) => (
    <a
      className="underline"
      href={`/?view=${page}`}
      onClick={(event) => show(event, page)}
      onPointerEnter={() => load(page)}
      onFocus={() => load(page)}
    >
      {TITLES[page]}
    </a>
  );
  const Page = document ? loaded[document] : undefined;
  return <>
    <span>I accept the {link('terms')} and {link('privacy')}.</span>
    <Dialog open={Boolean(document)} onOpenChange={open => { if (!open) setDocument(null); }}>
      <DialogContent size="lg" aria-describedby={undefined} closeLabel="Return to signup" onCloseAutoFocus={event => { event.preventDefault(); opener.current?.focus(); }}>
        <DialogTitle className="sr-only">{document ? TITLES[document] : TITLES.privacy}</DialogTitle>
        {Page ? <Page /> : document && failed[document] ? (
          <ErrorState
            title={`The ${TITLES[document]} didn't load`}
            description={<>Check your connection and try again, or <a className="underline" href={`/?view=${document}`} target="_blank" rel="noopener">open it in a new tab</a>. Your answers here stay as they are.</>}
            onRetry={() => load(document)}
          />
        ) : (
          <LoadingState title={`Loading the ${document ? TITLES[document] : TITLES.privacy}…`} />
        )}
      </DialogContent>
    </Dialog>
  </>;
}
