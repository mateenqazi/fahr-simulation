/** Keep one playhead across the loading film and the menu. */
export function openingMusic() {
  const song = new Audio(import.meta.env.BASE_URL + 'audio/frankfurt.wav');
  song.loop = true;
  song.volume = 0.3;
  const buttons = document.querySelectorAll<HTMLButtonElement>('.musicSwitch');
  let enabled = true;
  try { enabled = localStorage.getItem('menuMusic') !== 'off'; } catch { /* Private browsing. */ }
  const visible = () => !document.hidden && ['loading', 'menu'].includes(document.body.dataset.screen ?? '');
  const paint = () => {
    for (const button of buttons) {
      button.setAttribute('aria-pressed', String(!song.paused));
      button.querySelector('span')!.textContent = song.paused ? 'Play music' : 'Mute music';
    }
  };
  const sync = () => {
    if (!enabled || !visible()) song.pause();
    else if (song.paused) void song.play().catch(paint);
    paint();
  };
  song.onplaying = song.onpause = paint;
  for (const button of buttons) button.onclick = () => {
    enabled = song.paused;
    try { localStorage.setItem('menuMusic', enabled ? 'on' : 'off'); } catch { /* Session only. */ }
    sync();
  };
  // Autoplay may be denied until a trusted gesture. Leave toggle clicks to the button.
  const unlock = (event: Event) => {
    if (!(event.target instanceof Element && event.target.closest('.musicSwitch'))) sync();
  };
  document.addEventListener('click', unlock, true);
  document.addEventListener('keydown', unlock, true);
  document.addEventListener('visibilitychange', sync);
  new MutationObserver(sync).observe(document.body, { attributes: true, attributeFilter: ['data-screen'] });
  sync();
}
