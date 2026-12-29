import { language, t } from '../../i18n';
import { learningPlan } from '../../core/learning/plan';
import { topics, type Topic } from '../../core/learning/topics';
import type { Town } from '../../core/town';
import { h } from '../dom';
import { store } from './store';
import { topicSession } from './topics';
import type { StartSession } from './index';

const tips: Record<Topic, string> = {
  rightFirst: 'Slow early and look into the road on your right.',
  light: 'Find the stop line and allow room to brake.',
  stop: 'Stop completely at the line, then check visibility.',
  yield: 'Approach slowly and look for priority traffic.',
  left: 'Check the mirror, signal and wait for a safe gap.',
  right: 'Check the blind spot and watch the crossing.',
  roundabout: 'Watch circulating traffic and signal your exit.',
  zebra: 'Scan both pavements before reaching the stripes.',
  lanes: 'Check mirrors, signal and check the blind spot before moving over.',
  zone30: 'Keep speed down and check side streets.',
  fast: 'Practise adapting speed on roads posted at 70 km/h or more.',
  observation: 'Repeat a right turn with mirror and shoulder checks.',
  cyclist: 'Turn across a cycle facility. A rider may not appear every time.',
  tram: 'Come up behind a tram at its stop. Watch the doors and wait for people on the road.',
  bus: 'Watch for hazard lights, pass at walking pace, and let the bus leave.',
  parallel: 'Observe all around while reversing along the kerb.',
  bay: 'Keep all four wheels inside the bay.',
  turnAround: 'Check both ways before each change of direction.',
  emergency: 'Build up to 30 km/h and brake on the instruction.',
  hill: 'Set off uphill without rolling back.',
};

export class LearnPanel {
  readonly root = h('div', { class: 'learning' });
  constructor(private town: Town, private start: StartSession) {}

  shown() {
    const plan = learningPlan(store.drives());
    const launch = (topic: Topic, error: HTMLElement) => {
      try { this.start(topicSession(this.town, topic)); }
      catch (e) { error.textContent = t((e as Error).message); }
    };
    const cards = plan.map(({ topic, status, sessions, streak, setbacks, count }) => {
      const error = h('small', { role: 'status' });
      return h('article', { class: 'tile' }, h('small', {}, status), h('b', {}, topics[topic]),
        h('p', {}, tips[topic]), h('small', {}, sessions
          ? `${count} encounters · ${setbacks} of ${sessions} drives flagged · ${streak} recent unflagged` : 'No recorded attempts'),
        h('button', { class: 'second', onclick: () => launch(topic, error) }, t('Practise {topic}', { topic: language() === 'en' ? topics[topic].toLowerCase() : t(topics[topic]) })), error);
    });
    this.root.replaceChildren(h('h3', {}, 'Your next three'), h('p', {}, 'Recent mistakes come first, then new topics. Based on your last 30 drives on this device.'),
      h('div', { class: 'cards' }, ...cards.slice(0, 3)), h('h3', {}, 'More practice'),
      h('p', {}, 'Consistent means three recent sessions without a related flag. This is a practice guide, not an exam prediction.'),
      h('div', { class: 'cards' }, ...cards.slice(3)));
  }
}
