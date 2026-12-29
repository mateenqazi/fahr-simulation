/** Lets everything that waits have its turn. Unlike a timer, this takes no time by itself. */
export const nextTurn = () => new Promise<void>((done) => {
  const { port1, port2 } = new MessageChannel();
  port1.onmessage = () => {
    port1.close();
    done();
  };
  port2.postMessage(null);
});

/** Waits for the next picture of the page. A hidden page draws none, so it does not wait for ever. */
export const nextPicture = () => new Promise<void>((done) => {
  setTimeout(done, 100);
  requestAnimationFrame(() => setTimeout(done));
});

/** Milliseconds of work after which the page may draw again. The loading page moves without the main thread, so it stays smooth. */
const STRETCH = 60;

/**
 * Lets three.js prepare its materials without idle waiting. `compileAsync` works for 8 ms and then waits for the next
 * picture of the page, which took more than half of the time. During `work`, only every few of these waits is a real one.
 * Without a page, or while it is hidden, three.js does not wait for pictures at all.
 */
export async function withoutPauses<T>(work: () => Promise<T>): Promise<T> {
  if (typeof requestAnimationFrame === 'undefined') return work();
  const usual = window.requestAnimationFrame;
  const { port1, port2 } = new MessageChannel();
  const waiting: FrameRequestCallback[] = [];
  port1.onmessage = () => waiting.shift()?.(performance.now());
  let last = performance.now();
  window.requestAnimationFrame = (callback) => {
    if (performance.now() - last < STRETCH) {
      waiting.push(callback);
      port2.postMessage(null);
      return 0;
    }
    return usual.call(window, (now) => {
      last = performance.now();
      callback(now);
    });
  };
  try {
    return await work();
  } finally {
    window.requestAnimationFrame = usual;
    // Nobody waits for ever, also when the work has failed.
    for (const callback of waiting.splice(0)) usual.call(window, callback);
    port1.close();
  }
}
