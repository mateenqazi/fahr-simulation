import { adviceFor, EXAM_JUNCTIONS, isSpeeding, type Advice, type Driver, type Exam, type Fault } from '../core/exam';
import type { Turn } from '../core/town';
import { $, element } from './dom';
import type { Drive } from './Drive';
import { HINTS } from './hints';

const ARROWS: Record<Turn, string> = { straight: '↑', right: '↱', left: '↰' };
const NOTE_SECONDS = 4.5;
/** More notes at the same time would hide the road. */
const MOST_NOTES = 3;
/** A hint stays for this time at least, so that it can be read. */
const HINT_SECONDS = 0.7;

/** The displays during the drive: examiner, faults, hints and a small dashboard. */
export class Hud {
  private shownFaults = 0;
  private notes: { item: HTMLElement; left: number }[] = [];
  private hint: Advice | null = null;
  private hintFor = 0;
  private place = '';

  constructor(private onFault: () => void) {}

  reset() {
    this.shownFaults = 0;
    this.notes = [];
    $('notes').replaceChildren();
    this.showHint(null);
  }

  update(dt: number, drive: Drive, driver: Driver, withHints: boolean) {
    this.showDashboard(drive);
    this.showExaminer(drive.exam);
    this.showFaults(dt, drive.exam.faults);
    this.hintFor += dt;
    if (this.hintFor < HINT_SECONDS) return;
    this.showHint(withHints ? adviceFor(drive.exam, drive.car, driver, drive.pedestrians, drive.traffic.cars) : null);
  }

  /** Keeps the small dashboard on the steering wheel. When the wheel is out of sight, it goes to the lower edge. */
  placeOnWheel(hub: { x: number; y: number } | null) {
    const { x, y } = hub ?? { x: 0.5, y: 0.91 };
    const place = `translate(${(x * 100).toFixed(2)}vw, ${(Math.min(y, 0.94) * 100).toFixed(2)}vh) translate(-50%, -50%)`;
    if (place === this.place) return;
    this.place = place;
    $('dash').style.transform = place;
  }

  private showDashboard({ car, indicator, lights, town, wipers }: Drive) {
    const kmh = Math.round(Math.abs(car.speed) * 3.6);
    const limit = town.network.limitAt(car);
    $('speed').textContent = String(kmh);
    $('dash').classList.toggle('over', isSpeeding(car.speed, limit));
    $('limit').textContent = String(limit);
    $('gear').textContent = car.reverse ? 'R' : car.handbrake ? 'P' : 'D';
    const lamps = {
      handbrake: !!car.handbrake, abs: car.abs !== undefined, lights, wipers,
      left: indicator.lit && indicator.side < 0, right: indicator.lit && indicator.side > 0,
    };
    for (const [id, on] of Object.entries(lamps)) $(id).classList.toggle('on', on);
  }

  private showExaminer(exam: Exam) {
    $('sayDe').textContent = exam.lastSpeech.de;
    $('sayEn').textContent = exam.lastSpeech.en;
    $('arrow').textContent = exam.plan?.announced ? ARROWS[exam.plan.turn] : '';
    $('progress').textContent =
      exam.isPullingOver ? 'Final stop' : exam.mode === 'exam' ? `Junction ${Math.min(exam.passed + 1, EXAM_JUNCTIONS)} of ${EXAM_JUNCTIONS}` : 'Free drive';
  }

  private showHint(advice: Advice | null) {
    if (advice === this.hint) return;
    this.hint = advice;
    this.hintFor = 0;
    $('hint').classList.toggle('on', !!advice);
    if (!advice) return;
    const { key = '', text } = HINTS[advice];
    $('hintKey').textContent = key;
    $('hintText').textContent = text;
  }

  private showFaults(dt: number, faults: readonly Fault[]) {
    for (const fault of faults.slice(this.shownFaults)) {
      const item = element('li', '');
      item.classList.toggle('serious', fault.serious);
      item.append(element('small', fault.serious ? 'Serious fault' : 'Minor fault'), element('b', fault.en), element('span', fault.de));
      item.lastElementChild!.setAttribute('lang', 'de');
      $('notes').append(item);
      this.notes.push({ item, left: NOTE_SECONDS });
      this.onFault();
    }
    this.shownFaults = faults.length;
    for (const note of this.notes) note.left -= dt;
    while (this.notes.length && (this.notes[0].left <= 0 || this.notes.length > MOST_NOTES)) this.notes.shift()!.item.remove();
  }
}
