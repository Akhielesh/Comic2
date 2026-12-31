// Dropping files on a chat or on the Library page: the whole of it takes them, and says so while they are held over it.
// The message box finds the chat it stands in (`data-chat-drop`) and gets the files.
import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { cn } from '../../../lib/utils';
import { Icon } from '../../icons';
import { FADE_IN, INK, MUTED, OVERLAY, RADIUS_PANEL, Z } from '../studioDesign';

/** On the element that takes the drop; it must be positioned. */
export const DROP_AREA = 'data-chat-drop';

const holdsFiles = (event: DragEvent): boolean => Array.from(event.dataTransfer?.types ?? []).includes('Files');

// A file let go beside what takes it would otherwise replace the whole app with that file.
const refuse = (e: DragEvent): void => {
  if (!holdsFiles(e) || e.defaultPrevented) return;
  e.preventDefault();
  if (e.dataTransfer) e.dataTransfer.dropEffect = 'none';
};
/** Until the answer is called, a file let go where nothing takes it does nothing. */
export const refuseFileDrops = (): (() => void) => {
  window.addEventListener('dragover', refuse);
  window.addEventListener('drop', refuse);
  return () => {
    window.removeEventListener('dragover', refuse);
    window.removeEventListener('drop', refuse);
  };
};

/** The files of a drop. A folder cannot be read as a file; `folders` counts them so the person is told. */
export const filesOfDrop = (data: DataTransfer | null): { files: File[]; folders: number } => {
  const items = Array.from(data?.items ?? []).filter((i) => i.kind === 'file');
  const folders = items.filter((i) => i.webkitGetAsEntry?.()?.isDirectory).length;
  if (!folders) return { files: Array.from(data?.files ?? []), folders: 0 };
  return { files: items.filter((i) => !i.webkitGetAsEntry?.()?.isDirectory).flatMap((i) => i.getAsFile() ?? []), folders };
};

/** Mount it in the message box. `inside`: any element of the box. `title`: what letting go does. */
export const FileDrop: React.FC<{ inside: React.RefObject<HTMLElement | null>; title?: string; hint: string; onDrop(files: File[], folders: number): void }> = ({ inside, title = 'Drop to attach', hint, onDrop }) => {
  const [area, setArea] = useState<HTMLElement | null>(null);
  const [over, setOver] = useState(false);
  const drop = useRef(onDrop);
  drop.current = onDrop;

  useEffect(() => {
    const found = inside.current?.closest<HTMLElement>(`[${DROP_AREA}]`) ?? null;
    setArea(found);
    // Entering a child is a leave of its parent: counting them says when the pointer has really gone.
    let depth = 0;
    const gone = (): void => {
      depth = 0;
      setOver(false);
    };
    const enter = (e: DragEvent): void => {
      if (!holdsFiles(e)) return;
      depth += 1;
      setOver(true);
    };
    const leave = (e: DragEvent): void => {
      if (!holdsFiles(e)) return;
      depth -= 1;
      if (depth <= 0) gone();
    };
    const hold = (e: DragEvent): void => {
      if (!holdsFiles(e)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    };
    const take = (e: DragEvent): void => {
      gone();
      if (!holdsFiles(e) || e.defaultPrevented) return;
      e.preventDefault();
      const { files, folders } = filesOfDrop(e.dataTransfer);
      if (files.length || folders) drop.current(files, folders);
    };
    found?.addEventListener('dragenter', enter);
    found?.addEventListener('dragleave', leave);
    found?.addEventListener('dragover', hold);
    found?.addEventListener('drop', take);
    window.addEventListener('dragend', gone);
    return () => {
      found?.removeEventListener('dragenter', enter);
      found?.removeEventListener('dragleave', leave);
      found?.removeEventListener('dragover', hold);
      found?.removeEventListener('drop', take);
      window.removeEventListener('dragend', gone);
    };
  }, [inside]);

  if (!over || !area) return null;
  return createPortal(
    <div aria-hidden data-drop-sign="" className={cn('pointer-events-none absolute inset-0 grid place-items-center bg-[color:color-mix(in_srgb,var(--ds-canvas)_84%,transparent)] p-3', Z.editor, FADE_IN)}>
      <div className={cn('absolute inset-3 border-2 border-dashed border-[var(--ds-ink)]', RADIUS_PANEL)} />
      <div className={cn('sticky inset-y-6 flex max-w-xs flex-col items-center gap-1 px-6 py-5 text-center', OVERLAY)}>
        <Icon name="file-text" size={24} className={INK} />
        <p className={cn('text-[length:var(--ds-text-md)] font-semibold', INK)}>{title}</p>
        <div className={cn('text-balance text-[length:var(--ds-text-sm)] leading-5', MUTED)}>{hint}</div>
      </div>
    </div>,
    area
  );
};
