// A picture on paper: a page of its own that only the printer sees, with the picture as large as the paper lets it be.
let last: (() => void) | null = null;

export const printPicture = async (url: string, name: string): Promise<void> => {
  last?.();
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.tabIndex = -1;
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:180mm;height:1px;border:0;opacity:0;pointer-events:none';
  document.body.append(frame);
  const paper = frame.contentDocument;
  const view = frame.contentWindow;
  const clear = (): void => {
    if (last === clear) last = null;
    frame.remove();
  };
  last = clear;
  try {
    if (!paper || !view) throw new Error('no page to print from');
    paper.title = name;
    const style = paper.createElement('style');
    style.textContent = '@page{margin:12mm}html,body{margin:0;background:white}img{display:block;margin:auto;max-width:100%;max-height:96vh;image-orientation:from-image}';
    paper.head.append(style);
    const image = paper.createElement('img');
    image.alt = name;
    await new Promise<void>((done, fail) => {
      image.onload = () => done();
      image.onerror = () => fail(new Error('the picture did not load'));
      image.src = url;
      paper.body.append(image);
    });
    view.addEventListener('afterprint', () => setTimeout(clear, 500), { once: true });
    view.focus();
    view.print();
    // Some browsers never say that they are done.
    setTimeout(clear, 10 * 60_000);
  } catch (error) {
    clear();
    throw error;
  }
};
