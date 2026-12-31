import React, { useEffect, useState } from 'react';
import { IconButton } from '../../../ds/IconButton';
import { announce } from '../../../ds/announce';
import { Icon } from '../../../icons';
import { copyText } from './saveData';

/** One quiet button that copies words, and shows for a moment that it did. */
export const CopyText: React.FC<{ label: string; text: () => string; className?: string }> = ({ label, text, className }) => {
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!done) return;
    const timer = window.setTimeout(() => setDone(false), 2000);
    return () => window.clearTimeout(timer);
  }, [done]);
  return (
    <IconButton
      label={label}
      className={className}
      onClick={() => void copyText(text()).then((ok) => {
        setDone(ok);
        announce(ok ? 'Copied' : 'This browser did not allow copying');
      })}
    >
      <Icon name={done ? 'check' : 'copy'} size={16} />
    </IconButton>
  );
};
