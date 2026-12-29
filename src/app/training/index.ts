import { TASK_IDS, TASKS } from '../../core/exam';
import type { Session } from '../../core/session';
import type { Town } from '../../core/town';
import { language, t } from '../../i18n';
import { h } from '../dom';
import type { Wheel } from '../wheel';
import { RiskPanel } from './RiskPanel';
import { LearnPanel } from './LearnPanel';
import { PlacesPanel } from './PlacesPanel';
import { ProgressPanel } from './ProgressPanel';
import { RoutePanel } from './RoutePanel';
import { Looks, Quiz, type Practise } from '../../learn/LearnPage';
import { topicSession } from './topics';
import { WheelPanel } from './WheelPanel';

export type StartSession = (session: Partial<Session> & Pick<Session, 'kind'>) => void;
interface Panel {
  root: HTMLElement;
  shown?(): void;
  hidden?(): void;
}

/** The exercises for training alone */
function exercises(start: StartSession): Panel {
  const root = h('div', { class: 'cards' }, ...TASK_IDS.map((task) => h('div', { class: 'tile' },
    h('b', {}, TASKS[task][language()]), language() === 'de' ? null : h('span', { lang: 'de' }, TASKS[task].de), h('p', {}, TASKS[task].help), h('small', {}, TASKS[task].inExam ? 'Can be part of the test' : 'Not a part of the test, but useful'),
    h('button', { onclick: () => start({ kind: 'task', task, repeat: 3, title: TASKS[task].en }) }, 'Practise three times'))));
  return { root };
}

/** The quiz and the looks of the first page, also for those who come back */
function quiz(town: Town, start: StartSession): Panel {
  const message = h('p', { role: 'status' });
  const practise: Practise = (topic) => {
    try {
      start(topicSession(town, topic));
    } catch (error) {
      message.replaceChildren(t((error as Error).message));
    }
  };
  const parts = [new Quiz(practise), new Looks(practise)];
  return { root: h('div', { class: 'learning' }, message, ...parts.map((p) => p.root)), shown: () => parts.forEach((p) => p.open()) };
}

/** The training page with its tabs */
export class Training {
  private readonly panels: Record<string, Panel>;
  private open = 'Learn';
  private readonly tabs = new Map<string, HTMLButtonElement>();
  private readonly place = h('div', { class: 'tabPlace' });
  readonly routes: RoutePanel;

  constructor(root: HTMLElement, town: Town, wheel: Wheel, start: StartSession, onClose: () => void) {
    this.routes = new RoutePanel(town, start);
    this.panels = { Learn: new LearnPanel(town, start), Quiz: quiz(town, start), ...(town.squares ? { Places: new PlacesPanel(town, start), 'Risk map': new RiskPanel(town, start) } : {}), Progress: new ProgressPanel(town, start), Routes: this.routes, Exercises: exercises(start), 'Steering wheel': new WheelPanel(wheel) };
    const bar = h('div', { class: 'tabs', role: 'tablist' }, ...Object.keys(this.panels).map((name) => {
      const tab = h('button', { role: 'tab', onclick: () => this.choose(name) }, name);
      this.tabs.set(name, tab);
      return tab;
    }));
    root.replaceChildren(h('header', {}, h('h2', {}, 'Training'), h('small', {}, town.name), h('button', { class: 'second', onclick: onClose }, 'Back to menu')), bar, this.place);
  }

  choose(name = this.open) {
    this.panels[this.open].hidden?.();
    this.open = name;
    for (const [n, tab] of this.tabs) tab.setAttribute('aria-selected', String(n === name));
    const panel = this.panels[name];
    this.place.replaceChildren(panel.root);
    panel.shown?.();
  }

  close() {
    this.panels[this.open].hidden?.();
  }
}
