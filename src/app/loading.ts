import type { PrepareStep } from '../render/View';
import { $ } from './dom';
import type { Settings } from './settings';
import { PRACTICE } from './towns';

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

export function openLoading({ place, street, daytime }: Pick<Settings, 'place' | 'street' | 'daytime'>) {
  $('loadingPlace').textContent = place === PRACTICE ? 'Practice town' : `Frankfurt ${street || place}`;
  $('loading').dataset.daytime = daytime;
  void showStep('map');
}

/** Shows what happens now. The bar moves on by itself during the step, also while the page is busy. */
export function showStep(name: LoadingStep) {
  const { text, light, until, seconds } = STEPS[name];
  $('loading').dataset.light = light;
  $('loadingStep').textContent = text;
  const bar = $('loadingBar');
  bar.ariaValueNow = String(Math.round(until * 100));
  const { style } = bar.firstElementChild as HTMLElement;
  style.transitionDuration = `${seconds}s`;
  style.transform = `translateX(${(until - 1) * 100}%)`;
  return drawn();
}

export function showFailure(text: string) {
  $('loading').toggleAttribute('data-failed', true);
  $('loading').dataset.light = 'red';
  $('loadingStep').textContent = text;
}
