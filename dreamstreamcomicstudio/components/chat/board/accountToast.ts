// Notices from the boards. One about somebody's own things goes when they do: a notice that waits for a press, or is held
// under the pointer, would otherwise still be up when the next account signs in.
import { BOARD_OWNER_CHANGED } from '../../../services/board/owner';
import { announce, toast as show, type ToastHandle, type ToastOptions } from '../../ds';

let last: ToastHandle | null = null;
if (typeof window !== 'undefined') {
  window.addEventListener(BOARD_OWNER_CHANGED, () => {
    last?.dismiss();
    announce('');
    announce('', 'assertive');
  });
}

export const toast = (options: ToastOptions): ToastHandle => (last = show(options));
