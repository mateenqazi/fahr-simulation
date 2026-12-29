import type { Daytime } from '../core/conditions';
import type { PrepareStep } from '../render/View';
import { t } from '../i18n';
import { $ } from './dom';
import type { Settings } from './settings';
import { PRACTICE } from './practice';

export type LoadingStep = 'map' | PrepareStep | 'ready';

interface Part {
  text: string;
  light: 'red' | 'yellow' | 'green';
  /** The bar at the end of this step, from 0 to 1 */
  until: number;
  /** About how many seconds it takes on a first visit */
  seconds: number;
}

export const STEPS: Record<LoadingStep, Part> = {
  map: { text: 'Reading the map …', light: 'red', until: 0.15, seconds: 1.5 },
  cars: { text: 'Bringing in the cars and the people …', light: 'red', until: 0.35, seconds: 1.5 },
  streets: { text: 'Building streets and houses …', light: 'red', until: 0.55, seconds: 3 },
  materials: { text: 'Planting trees and painting the lines …', light: 'yellow', until: 0.88, seconds: 6 },
  mirrors: { text: 'Adjusting your mirrors …', light: 'yellow', until: 0.97, seconds: 2 },
  ready: { text: 'Ready. Have a good drive!', light: 'green', until: 1, seconds: 0.3 },
};

/** Waits until the browser has drawn the page. A hidden page draws nothing, so do not wait for ever. */
const drawn = () => new Promise<void>((done) => {
  setTimeout(done, 100);
  requestAnimationFrame(() => setTimeout(done));
});

/** The pictures in `public/start`: three places in Frankfurt for each light, taken in the game itself with its best graphics */
export const SCENES = 3;
export const LIGHTS: Record<Daytime, 'day' | 'evening' | 'night'> = { morning: 'day', noon: 'day', day: 'day', evening: 'evening', night: 'night' };
export const sceneFile = (daytime: Daytime, n: number) => `start/${LIGHTS[daytime]}-${n + 1}.webp`;

/** Shows the first place at once. The others follow, and only when all are there does the camera go from one to the next. */
function openScenes(daytime: Daytime) {
  const scenes = $('loadingScenes');
  const [first, ...others] = scenes.querySelectorAll('img');
  const load = (image: HTMLImageElement, n: number) => {
    image.src = import.meta.env.BASE_URL + sceneFile(daytime, n);
    return image.decode();
  };
  const shown = load(first, 0);
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return void shown.catch(() => {});
  shown.then(() => Promise.all(others.map((image, n) => load(image, n + 1)))).then(() => scenes.toggleAttribute('data-moving', true)).catch(() => {
    // The first picture stays, or the colours of the sky.
  });
}

export function openLoading({ place, street, daytime }: Pick<Settings, 'place' | 'street' | 'daytime'>) {
  const isPractice = place === PRACTICE;
  const city = isPractice ? t('Practice town') : 'Frankfurt';
  const where = isPractice ? '' : street || place;
  // One element for each letter, so that they can come one after the other; a screen reader still gets whole words.
  $('loadingCity').replaceChildren(...[...city].map((letter, n) => {
    const part = document.createElement('span');
    part.textContent = letter;
    part.style.setProperty('--n', String(n));
    return part;
  }));
  $('loadingPlace').textContent = where;
  $('loadingCity').parentElement!.ariaLabel = `${city} ${where}`.trim();
  $('loading').dataset.daytime = daytime;
  openScenes(daytime);
  void showStep('map');
}

/** The needle of the speedometer in degrees: with the town complete, it stands at 50 km/h, the limit in towns. Its scale has 4 degrees for 1 km/h. */
export const needleAt = (share: number) => -120 + 4 * 50 * share;

/** Shows what happens now. The bar moves on by itself during the step, also while the page is busy. */
export function showStep(name: LoadingStep) {
  const { text, light, until, seconds } = STEPS[name];
  $('loading').dataset.light = light;
  $('loadingStep').textContent = t(text);
  const bar = $('loadingBar');
  bar.ariaValueNow = String(Math.round(until * 100));
  const { style } = bar.firstElementChild as HTMLElement;
  style.transitionDuration = `${seconds}s`;
  style.transform = `translateX(${(until - 1) * 100}%)`;
  const needle = $('loadingNeedle').style;
  needle.transitionDuration = `${seconds}s`;
  needle.transform = `rotate(${needleAt(until)}deg)`;
  return drawn();
}

/** Says what went wrong. With `again`, there is a button to try once more. */
export function showFailure(text: string, again?: () => void) {
  $('loading').toggleAttribute('data-failed', true);
  $('loading').dataset.light = 'red';
  $('loadingStep').textContent = text;
  if (!again) return;
  const button = document.createElement('button');
  button.textContent = t('Try again');
  button.onclick = again;
  $('loadingStep').after(button);
}
