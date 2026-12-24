import './styles/base.css';
import './styles/panels.css';
import './styles/hud.css';
import { Game } from './app/Game';

const game = new Game();

// For looking into a running drive from the browser console.
if (import.meta.env.DEV) Object.assign(window, { game });
