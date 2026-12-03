import React, { useEffect, useRef } from 'react';
import { X, Download } from 'lucide-react';
import { buttonClasses } from '../ds/Button';
import { IconButton } from '../ds/IconButton';
import { HAIRLINE, RADIUS_PANEL, RADIUS_PILL, SCRIM, SHADOW_SOFT, TWO_LINE_TEXT, Z } from '../chat/studioDesign';
import { ModalPortal } from './ModalPortal';
import { useDialogA11y } from '../studio/kit/useDialogA11y';

interface ImagePreviewModalProps {
  imageUrl: string;
  title?: string;
  onClose: () => void;
}

/**
 * The classic editor's big view of one picture. A modal for the keyboard too: it is a named dialog, focus moves to
 * Close when it opens, Tab and Shift+Tab stay on its two controls (Download, Close) instead of reaching the page under
 * the scrim, and Esc closes it and puts focus back on whatever opened it (the shared useDialogA11y).
 */
export const ImagePreviewModal: React.FC<ImagePreviewModalProps> = ({ imageUrl, title, onClose }) => {
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  // Declared first, so it notes the opener before Close takes the focus.
  useDialogA11y(true, onClose);
  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      const dialog = dialogRef.current;
      if (event.key !== 'Tab' || !dialog) return;
      const controls = Array.from(dialog.querySelectorAll<HTMLElement>('a[href], button:not([disabled])'));
      if (!controls.length) return;
      const first = controls[0];
      const last = controls[controls.length - 1];
      const at = document.activeElement;
      const inside = !!at && dialog.contains(at);
      if (event.shiftKey ? at === first || !inside : at === last || !inside) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);
  return (
    <ModalPortal>
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-label={title || 'Image preview'} className={`fixed inset-0 ${Z.dialog} ${SCRIM} flex items-center justify-center p-4`} onClick={onClose}>
        <div className="relative flex max-h-[90vh] w-full max-w-5xl flex-col items-center" onClick={e => e.stopPropagation()}>
          <div className="absolute right-0 top-0 -mt-12 flex items-center gap-2">
            <a
              href={imageUrl}
              download={`dreamstream-${Date.now()}.png`}
              aria-label="Download"
              title="Download"
              className={buttonClasses({ variant: 'outline', size: 'icon' })}
              onClick={(e) => e.stopPropagation()}
            >
              <Download aria-hidden="true" />
            </a>
            <IconButton ref={closeRef} label="Close" variant="outline" size="lg" onClick={onClose}>
              <X />
            </IconButton>
          </div>

          <img
            src={imageUrl}
            alt={title || 'Preview'}
            className={`max-h-[80vh] max-w-full bg-[var(--ds-well)] ${RADIUS_PANEL} ${HAIRLINE} ${SHADOW_SOFT}`}
          />

          {title && (
            <div className={`mt-4 max-w-full bg-[var(--ds-raised)] px-4 py-1.5 text-[length:var(--ds-text-base)] font-medium text-[var(--ds-ink)] ${RADIUS_PILL} ${HAIRLINE} ${SHADOW_SOFT} ${TWO_LINE_TEXT}`}>
              {title}
            </div>
          )}
        </div>
      </div>
    </ModalPortal>
  );
};
