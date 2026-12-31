// The Markdown parser asks a page what the letter `&eacute;` stands for, once, while it loads. The reader's worker has no
// page, so something that knows the same names stands there for as long as the loading takes.
import { plainLetters } from '../../packages/platform-read/src/htmlTree';

export const loadMarkdown = async <T>(load: () => Promise<T>): Promise<T> => {
  if (typeof document !== 'undefined') return load();
  const scope = globalThis as { document?: unknown };
  scope.document = {
    createElement: () => ({
      textContent: '',
      set innerHTML(words: string) {
        this.textContent = plainLetters(words);
      }
    })
  };
  try {
    return await load();
  } finally {
    delete scope.document;
  }
};
