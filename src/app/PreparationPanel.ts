import type { MirrorName, Preparation } from '../core/vehicle/preparation';
import type { Eyes } from '../render/ViewCamera';
import { language, t } from '../i18n';
import { h } from './dom';

type Part = 'seat' | MirrorName | 'belt' | 'question';
const PARTS: Record<Part, { title: string; help: string }> = {
  seat: { title: 'Seat', help: 'Move the seat until you see the instruments well and the wheel is neither far away nor close. The slider is right near its middle.' },
  left: { title: 'Left mirror', help: 'You should see the road behind you, and a narrow strip of your own car on the inner side.' },
  inside: { title: 'Inside mirror', help: 'You should see the whole road through the back window.' },
  right: { title: 'Right mirror', help: 'You should see the road and the kerb behind you, and a narrow strip of your own car.' },
  belt: { title: 'Seat belt', help: 'Fasten the belt after the seat is right.' },
  question: { title: 'Safety check', help: 'The examiner asks one question about the car.' },
};
/** Where the driver looks for each part; the numbers are those of the mirrors in the cabin */
const EYES: Record<Part, Eyes> = {
  seat: { look: 0, mirror: false }, belt: { look: 0, mirror: false }, question: { look: 0, mirror: false },
  left: { look: -0.33, mirror: false }, right: { look: 0.5, mirror: false }, inside: { look: 0, mirror: true },
};

/** Seat, mirrors, belt and safety check, before the car moves off */
export class PreparationPanel {
  private part: Part = 'seat';
  private preparation: Preparation | null = null;
  private help = true;
  private english = true;

  constructor(private readonly root: HTMLElement, private readonly onChange: (p: Preparation) => void, private readonly onReady: () => void) {}

  get eyes(): Eyes {
    return EYES[this.part];
  }

  /** With help, each part says when it is right. */
  show(preparation: Preparation, help: boolean, english: boolean) {
    [this.preparation, this.help, this.english, this.part] = [preparation, help, english && language() !== 'de', 'seat'];
    this.draw();
  }

  private isDone(part: Part) {
    const p = this.preparation!;
    if (part === 'seat') return p.isSeatSet;
    if (part === 'belt') return p.belt;
    if (part === 'question') return p.answer !== null;
    return p.isMirrorSet(part);
  }

  private changed() {
    this.onChange(this.preparation!);
    this.root.querySelectorAll<HTMLElement>('[data-part]').forEach((tab) => tab.classList.toggle('done', this.help && this.isDone(tab.dataset.part as Part)));
  }

  private slider(title: string, value: number, set: (value: number) => void) {
    const input = h('input', { type: 'range', min: '-1', max: '1', step: '0.02', oninput: () => {
      set(Number(input.value));
      this.changed();
    } });
    input.value = String(value);
    return h('label', {}, title, input);
  }

  private controls(): HTMLElement[] {
    const p = this.preparation!;
    if (this.part === 'seat') return [this.slider('Back and forward', p.seat, (v) => (p.seat = v))];
    if (this.part === 'belt') return [h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: p.belt, onchange: (e: Event) => {
      p.belt = (e.target as HTMLInputElement).checked;
      this.changed();
    } }), 'The belt is fastened')];
    if (this.part === 'question') {
      const { question } = p;
      return [h('p', {}, h('b', { lang: 'de' }, question.de), this.english ? h('span', {}, question.en) : null), ...question.answers.map((a, n) => h('label', { class: 'check' },
        h('input', { type: 'radio', name: 'answer', checked: p.answer === n, onchange: () => {
          p.answer = n;
          this.changed();
        } }), h('span', {}, h('span', { lang: 'de' }, a.de), this.english ? h('small', {}, ` ${a.en}`) : null)))];
    }
    const mirror = p.mirrors[this.part];
    return [this.slider('Left and right', mirror.yaw, (v) => (mirror.yaw = v)), this.slider('Up and down', mirror.pitch, (v) => (mirror.pitch = v))];
  }

  private draw() {
    const parts = Object.keys(PARTS) as Part[];
    const next = parts[parts.indexOf(this.part) + 1];
    this.root.replaceChildren(
      h('h2', {}, 'Prepare the car'),
      h('div', { class: 'tabs' }, ...parts.map((part) => h('button', { 'data-part': part, 'aria-pressed': String(part === this.part), onclick: () => {
        this.part = part;
        this.draw();
      } }, PARTS[part].title))),
      h('p', {}, PARTS[this.part].help), ...this.controls(),
      h('div', { class: 'buttons' },
        next ? h('button', { class: 'second', onclick: () => {
          this.part = next;
          this.draw();
        } }, t('Next: {part}', { part: t(PARTS[next].title) })) : null,
        h('button', { onclick: () => this.onReady() }, 'I am ready to drive'),
        this.help ? h('button', { class: 'second', onclick: () => {
          this.preparation!.setAll();
          this.changed();
          this.draw();
        } }, 'Do everything for me') : null),
    );
    this.changed();
  }
}
