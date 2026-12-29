import { t } from '../i18n';

/** The loudness of the song on the first pages: speech beside the computer stays easy to understand. */
export const LEVEL = 0.5;
/** Seconds: the song leaves softly when the drive begins, and quickly when somebody switches it off. */
export const FADES = { in: 1.6, drive: 1.8, off: 0.25 };

let isOn = true;
/** The small sounds of the buttons follow the same switch as the music. */
export const hasMenuSound = () => isOn;

/** Keep one playhead across the loading film and the menu. The song is our own: tools/music.mjs. */
export function openingMusic() {
  const song = new Audio(import.meta.env.BASE_URL + 'audio/frankfurt.m4a');
  song.loop = true;
  song.volume = 0;
  const buttons = document.querySelectorAll<HTMLButtonElement>('.musicSwitch');
  let enabled = true;
  try { enabled = localStorage.getItem('menuMusic') !== 'off'; } catch { /* Private browsing. */ }
  isOn = enabled;
  const isHere = () => ['loading', 'menu'].includes(document.body.dataset.screen ?? '');
  let isLeaving = false;
  const paint = () => {
    const plays = !song.paused && !isLeaving;
    for (const button of buttons) {
      button.setAttribute('aria-pressed', String(plays));
      button.querySelector('span')!.textContent = t(plays ? 'Mute music' : 'Play music');
    }
  };
  let timer: ReturnType<typeof setInterval> | undefined;
  const fade = (to: number, seconds: number, then?: () => void) => {
    clearInterval(timer);
    const [from, start] = [song.volume, performance.now()];
    timer = setInterval(() => {
      const t = Math.min(1, (performance.now() - start) / 1000 / seconds);
      song.volume = from + (to - from) * t;
      if (t < 1) return;
      clearInterval(timer);
      then?.();
    }, 30);
  };
  const leave = (seconds: number) => {
    if (song.paused || isLeaving) return;
    isLeaving = true;
    fade(0, seconds, () => { isLeaving = false; song.pause(); paint(); });
  };
  const sync = () => {
    // Timers of a hidden page are slow, so it stops at once there.
    if (document.hidden) { clearInterval(timer); isLeaving = false; song.volume = 0; song.pause(); }
    else if (!enabled || !isHere()) leave(enabled ? FADES.drive : FADES.off);
    else if (song.paused || isLeaving) {
      isLeaving = false;
      // The browser allows this only while it handles a click or a key.
      if (song.paused) void song.play().then(() => fade(LEVEL, FADES.in), paint);
      else fade(LEVEL, FADES.in);
    }
    paint();
  };
  song.onplaying = song.onpause = paint;
  for (const button of buttons) button.onclick = () => {
    isOn = enabled = song.paused || isLeaving;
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
