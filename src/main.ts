import './styles/base.css';
import './styles/panels.css';
import './styles/menu.css';
import './styles/hud.css';
import './styles/training.css';
import './styles/loading/loading.css';
import { openingMusic } from './audio/opening';
import { Game } from './app/Game';
import { $ } from './app/dom';
import { openLoading, showFailure, showStep } from './app/loading';
import { fillPlaces, loadSettings } from './app/settings';
import { connectMenuMotion } from './app/menuMotion';
import { loadDistricts, loadTown, lostRules } from './app/towns';

async function start() {
  const settings = loadSettings();
  openLoading(settings);
  openingMusic();
  connectMenuMotion();
  // The picture part is large; the page shows its first text without waiting for it.
  const [{ View }, town, districts] = await Promise.all([import('./render/View'), loadTown(settings.place, settings.street), loadDistricts()]);
  fillPlaces(districts);
  $('lostRules').textContent = lostRules();
  // With ?webgl in the address, the older technique can be tested in a new browser.
  const forceWebGL = new URLSearchParams(location.search).has('webgl');
  const view = await View.create($<HTMLCanvasElement>('view'), forceWebGL, town, showStep);
  const game = new Game(view, town);
  await game.open(showStep);
  void showStep('ready');
  // For looking into a running drive from the browser console.
  if (import.meta.env.DEV) Object.assign(window, { game });
}

start().catch((error: unknown) => {
  console.error(error);
  showFailure('The 3D picture could not start. Please use a current browser and turn on hardware acceleration.');
});
