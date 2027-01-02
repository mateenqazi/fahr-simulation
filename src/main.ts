import './styles/base.css';
import './styles/panels.css';
import './styles/menu.css';
import './styles/hud.css';
import './styles/touch.css';
import './styles/training.css';
import './styles/loading/loading.css';
import './styles/landing.css';
import { countEvent } from './app/counting';
import { openLoading, showFailure } from './app/loading';
import { lastPlace } from './app/practice';
import { openLanguage, t } from './i18n';
import { openLanding, rememberVisit, type Wish } from './landing';

await openLanguage();

const load = () => import('./simulator');
/** The 3D engine, the town and the sound come only now. */
async function drive(wish: Wish) {
  document.body.dataset.screen = 'loading';
  openLoading(lastPlace());
  try {
    const { openSimulator } = await load();
    rememberVisit();
    await openSimulator(wish);
  } catch (error) {
    console.error(error);
    countEvent('loadingFailed', navigator.onLine ? 'code' : 'offline');
    showFailure(t(navigator.onLine ? 'The simulator could not be loaded.' : 'There is no connection to the internet. The town has to be loaded first.'), () => location.reload());
  }
}

// index.html decides before the first picture, so that nothing flashes.
if (document.body.dataset.screen === 'landing') openLanding((wish) => void drive(wish), () => void load().catch(() => {}));
else void drive('menu');
