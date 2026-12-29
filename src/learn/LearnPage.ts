import { h } from '../app/dom';
import type { Topic } from '../core/learning/topics';
import { language, t } from '../i18n';
import { MANOEUVRES, nextStep, REPLIES, STEPS, type Step } from './looks';
import { inOrder, noteAnswer, noteLooks, readQuiz } from './progress';
import { LAW_URL, QUESTIONS, type Question } from './questions';
import { drawScene } from './scenes';

/** Starts the simulator with a topic; it is left out where that is not possible. */
export type Practise = (topic: Topic) => void;
const own = (words: { en: string; de: string }) => words[language()];

/** Mixes the answers, the same way for the same question on the same visit */
function mixed<T>(list: readonly T[], random: () => number): T[] {
  const all = [...list];
  for (let n = all.length - 1; n > 0; n--) {
    const k = Math.floor(random() * (n + 1));
    [all[n], all[k]] = [all[k], all[n]];
  }
  return all;
}

/** Questions with drawings. Nothing here needs the 3D town. */
export class Quiz {
  readonly root = h('section', { class: 'quiz', 'aria-label': t('Quiz') });
  private list: Question[] = [];
  private at = 0;
  private right = 0;

  constructor(private readonly practise: Practise | null, private readonly random: () => number = Math.random) {}

  open() {
    [this.list, this.at, this.right] = [inOrder(QUESTIONS, readQuiz()), 0, 0];
    this.draw();
  }

  private draw() {
    const question = this.list[this.at];
    if (!question) return this.finish();
    const { id, scene, seen, ask, answers, why, law, practise } = question;
    const picture = h('div', { class: 'scene' });
    picture.innerHTML = drawScene(scene, own(seen));
    const feedback = h('div', { class: 'feedback', role: 'status' });
    const buttons = mixed(answers, this.random).map((answer) => {
      const button = h('button', { class: 'second answer', type: 'button', onclick: () => {
        const isRight = answer === answers[0];
        noteAnswer(id, isRight);
        if (isRight) this.right++;
        for (const [other, b] of buttons) {
          b.disabled = true;
          // Not only a colour: a sign says it, too.
          if (other === answers[0]) b.classList.add('right');
          else if (other === answer) b.classList.add('wrong');
        }
        const next = h('button', { type: 'button', onclick: () => { this.at++; this.draw(); } }, t(this.at + 1 < this.list.length ? 'Next question' : 'See the result'));
        feedback.replaceChildren(
          h('b', {}, t(isRight ? 'Right.' : 'Not right.')), h('p', {}, own(why)),
          h('small', {}, h('a', { href: LAW_URL, target: '_blank', rel: 'noopener' }, `StVO ${law}`)),
          h('div', { class: 'buttons' }, next, practise && this.practise ? h('button', { class: 'second', type: 'button', onclick: () => this.practise!(practise) }, t('Practise this in the simulator')) : null));
        next.focus();
      } }, own(answer));
      return [answer, button] as const;
    });
    const title = h('h3', { tabindex: '-1' }, own(ask));
    this.root.replaceChildren(
      h('p', { class: 'where' }, t('Question {n} of {all}', { n: this.at + 1, all: this.list.length })),
      h('div', { class: 'card' }, picture, h('div', {}, h('p', {}, own(seen)), title, h('div', { class: 'answers' }, ...buttons.map(([, b]) => b)), feedback)));
    if (this.at) title.focus();
  }

  private finish() {
    const title = h('h3', { tabindex: '-1' }, t('{right} of {all} right', { right: this.right, all: this.list.length }));
    this.root.replaceChildren(title, h('p', {}, t('These are our own examples for learning, not questions of the official test. A quiz says nothing about how you drive.')),
      h('button', { type: 'button', onclick: () => this.open() }, t('Start again')));
    title.focus();
  }
}

/** Mirror, signal and shoulder in the right order, without time and without a car */
export class Looks {
  readonly root = h('section', { class: 'looks', 'aria-label': t('Looking around') });
  private at = 0;

  constructor(private readonly practise: Practise | null) {}

  open() {
    this.at = 0;
    this.draw();
  }

  private draw() {
    const manoeuvre = MANOEUVRES[this.at];
    let done = 0;
    const list = h('ol', { class: 'steps' });
    const status = h('p', { role: 'status' });
    const more = h('div', { class: 'buttons' });
    const keys = Object.keys(STEPS) as Step[];
    const choose = (step: Step) => {
      if (done === manoeuvre.steps.length) return;
      const reply = nextStep(manoeuvre.steps, done, step);
      status.textContent = own(REPLIES[reply]);
      if (reply !== 'good' && reply !== 'done') return;
      done++;
      list.append(h('li', {}, own(STEPS[step])));
      if (reply !== 'done') return;
      noteLooks(manoeuvre.id);
      const isLast = this.at === MANOEUVRES.length - 1;
      const next = h('button', { type: 'button', onclick: () => { this.at = isLast ? 0 : this.at + 1; this.draw(); this.root.querySelector<HTMLElement>('h3')!.focus(); } }, t(isLast ? 'Start again' : 'Next one'));
      more.replaceChildren(next, h('button', { type: 'button', class: 'second', onclick: () => this.draw() }, t('Once more')),
        this.practise ? h('button', { type: 'button', class: 'second', onclick: () => this.practise!('observation') }, t('Practise this in the simulator')) : '');
      next.focus();
    };
    this.root.onkeydown = (e) => {
      const step = keys[Number(e.key) - 1];
      if (step) choose(step);
    };
    this.root.replaceChildren(
      h('p', { class: 'where' }, t('{n} of {all}', { n: this.at + 1, all: MANOEUVRES.length })),
      h('h3', { tabindex: '-1' }, own(manoeuvre)),
      h('p', {}, t('Choose the steps in the right order. Take your time. The keys 1 to 5 work, too.')),
      h('div', { class: 'stepButtons' }, ...keys.map((step, n) => h('button', { type: 'button', class: 'second', onclick: () => choose(step) }, h('kbd', {}, String(n + 1)), ' ', own(STEPS[step])))),
      list, status, more);
  }
}
