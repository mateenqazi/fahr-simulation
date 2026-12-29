import { openingMusic } from './audio/opening';
import { countEvent } from './app/counting';
import { $ } from './app/dom';
import { showFailure, showStep } from './app/loading';
import { connectMenuMotion } from './app/menuMotion';
import { easier, MOST_TRIES, readAttempt, writeAttempt } from './app/recovery';
import { fillPlaces, loadSettings } from './app/settings';
import { loadDistricts, loadTown, lostRules } from './app/towns';
import { roughly } from './core/events';
import { t } from './i18n';
import type { Wish } from './landing';
import { paintAhead } from './render/surfaces/ahead';

async function start(wish: Wish) {
  const began = performance.now();
  const settings = loadSettings();
  const attempt = readAttempt();
  openingMusic();
  connectMenuMotion();
  void paintAhead();
  // The picture part is large; the page shows its first text without waiting for it.
  const picture = import('./render/View');
  // With ?webgl in the address, the older technique can be tested in a new browser.
  const forceWebGL = new URLSearchParams(location.search).has('webgl') || easier(attempt.tries).webgl;
  // The cars, the people and the map come at the same time.
  const loading = picture.then(({ View }) => View.load($<HTMLCanvasElement>('view'), forceWebGL));
  // Its failure is told where it is waited for.
  loading.catch(() => {});
  const [{ View }, { Game }, town, districts] = await Promise.all([picture, import('./app/Game'), loadTown(settings.place, settings.street), loadDistricts()]);
  fillPlaces(districts);
  $('lostRules').textContent = lostRules();
  const view = await View.create(loading, town, showStep);
  const game = new Game(view, town, attempt);
  await game.open(showStep);
  void showStep('ready');
  countEvent('loadingFinished', roughly((performance.now() - began) / 1000));
  if (easier(attempt.tries).low) countEvent('qualityReduced');
  game.begin(wish);
  // For looking into a running drive from the browser console.
  if (import.meta.env.DEV) Object.assign(window, { game });
}

export const openSimulator = (wish: Wish) => start(wish).catch((error: unknown) => {
  console.error(error);
  const { tries } = readAttempt();
  const isOffline = !navigator.onLine;
  countEvent('loadingFailed', isOffline ? 'offline' : 'graphics');
  showFailure(isOffline
    ? t('There is no connection to the internet. The town has to be loaded first.')
    : t('The 3D picture could not start. Please use a current browser and turn on hardware acceleration.'),
  // Each try asks less of the graphics card. Without a connection, nothing else would help.
  isOffline || tries < MOST_TRIES ? () => {
    if (!isOffline) writeAttempt({ tries: tries + 1, resume: false });
    location.reload();
  } : undefined);
});
