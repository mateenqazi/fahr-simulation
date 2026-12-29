import './styles/base.css';
import './styles/panels.css';
import './styles/menu.css';
import './styles/hud.css';
import './styles/training.css';
import './styles/loading/loading.css';
import { openingMusic } from './audio/opening';
import { $ } from './app/dom';
import { openLoading, showFailure, showStep } from './app/loading';
import { connectMenuMotion } from './app/menuMotion';
import { fillPlaces, loadSettings } from './app/settings';
import { loadDistricts, loadTown, lostRules } from './app/towns';
import { paintAhead } from './render/surfaces/ahead';

async function start() {
  const settings = loadSettings();
  openLoading(settings);
  openingMusic();
  connectMenuMotion();
  void paintAhead();
  // The picture part is large; the page shows its first text without waiting for it.
  const picture = import('./render/View');
  // With ?webgl in the address, the older technique can be tested in a new browser.
  const forceWebGL = new URLSearchParams(location.search).has('webgl');
  // The cars, the people and the map come at the same time.
  const loading = picture.then(({ View }) => View.load($<HTMLCanvasElement>('view'), forceWebGL));
  // Its failure is told where it is waited for.
  loading.catch(() => {});
  const [{ View }, { Game }, town, districts] = await Promise.all([picture, import('./app/Game'), loadTown(settings.place, settings.street), loadDistricts()]);
  fillPlaces(districts);
  $('lostRules').textContent = lostRules();
  const view = await View.create(loading, town, showStep);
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
