/** Older live weather is asked for again, in milliseconds. The service has new values every 15 minutes. */
export const OLD = 15 * 60_000;

/**
 * A page can stay open for hours. As soon as somebody uses the menu again, the switch asks for the weather once more, so
 * nothing is sent while nobody is there. A drive keeps the weather with which it began.
 */
export function renewWeather() {
  let asked = 0;
  const live = () => document.getElementById('liveWeather') as HTMLInputElement | null;
  document.addEventListener('change', ({ target }) => {
    if (target === live()) asked = Date.now();
  });
  const check = () => {
    if (document.hidden || document.body.dataset.screen !== 'menu' || Date.now() - asked < OLD) return;
    const field = live();
    if (field?.checked) field.dispatchEvent(new Event('change', { bubbles: true }));
  };
  for (const kind of ['pointermove', 'pointerdown', 'keydown', 'visibilitychange']) document.addEventListener(kind, check);
}
