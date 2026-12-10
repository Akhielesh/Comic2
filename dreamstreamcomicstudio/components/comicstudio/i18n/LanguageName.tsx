// A language named the app's way (owner decision 24): its name in the app's language first ("Telugu"), then its own
// name ("తెలుగు") as quieter secondary text, tagged with its lang and dir so a screen reader says it in that voice.
// The studio's Languages tab, the translation card and the review sheet name editions with it.

import React from 'react';
import { languageName, ownLanguageName } from '../../../shared/appLanguage';
import { dirOf } from '../../../shared/comic/languages';

export const LanguageName: React.FC<{
  code: string;
  /** Classes for the app-language name (e.g. break-words in a chip). */
  className?: string;
  /** Classes for the language's own name (size, muted ink, spacing). */
  ownClassName?: string;
}> = ({ code, className, ownClassName = 'ml-1.5 font-normal text-[var(--ds-muted)]' }) => {
  const own = ownLanguageName(code);
  return (
    <>
      <span className={className}>{languageName(code)}</span>
      {own && (
        <span lang={code} dir={dirOf(code)} className={ownClassName}>
          {own}
        </span>
      )}
    </>
  );
};

export default LanguageName;
