// localStorage with a limit, for tests of what the app does in a browser that is full. Undone by vi.restoreAllMocks().
import { vi } from 'vitest';

const used = (): number => Array.from({ length: window.localStorage.length }, (_, i) => window.localStorage.key(i)!).reduce((n, k) => n + k.length + window.localStorage.getItem(k)!.length, 0);

/** From now on only `room` more characters fit; what is taken out makes room again. */
export const fillStorage = (room: number): void => {
  const write = Storage.prototype.setItem;
  const most = used() + room;
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key: string, value: string) {
    const was = this.getItem(key);
    const after = used() - (was === null ? 0 : key.length + was.length) + key.length + value.length;
    if (this === window.localStorage && after > most) throw new DOMException('no room', 'QuotaExceededError');
    write.call(this, key, value);
  });
};
