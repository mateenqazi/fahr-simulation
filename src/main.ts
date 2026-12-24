import './styles/base.css';
import './styles/panels.css';
import './styles/hud.css';
import { Game } from './app/Game';
import { $ } from './app/dom';

async function start() {
  // The picture part is large; the page shows its first text without waiting for it.
  const { View } = await import('./render/View');
  // With ?webgl in the address, the older technique can be tested in a new browser.
  const forceWebGL = new URLSearchParams(location.search).has('webgl');
  const view = await View.create($<HTMLCanvasElement>('view'), forceWebGL);
  const game = new Game(view);
  await game.open();
  // For looking into a running drive from the browser console.
  if (import.meta.env.DEV) Object.assign(window, { game });
}

start().catch((error: unknown) => {
  console.error(error);
  $('loading').textContent = 'The 3D picture could not start. Please use a current browser and turn on hardware acceleration.';
});
