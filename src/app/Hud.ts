import { displayedKmh } from '../core/car/speed';
import { keyboard } from './keymap';
import { gearLabel } from '../core/car/powertrain';
import { nameOn } from '../core/town';
import { roadStudy } from '../core/roadStudy';
import { adviceFor, isSpeeding, STAGES, TASKS, type Advice, type Driver, type Exam, type Fault } from '../core/exam';
import type { Turn } from '../core/town';
import { language, t } from '../i18n';
import { $, element } from './dom';
import type { Drive } from './Drive';
import { HINTS } from './hints';

const ARROWS: Record<Turn, string> = { straight: '↑', right: '↱', left: '↰' };
function dashboardText(id: string, value: string) {
  const item = $(id);
  if (item.textContent !== value) item.textContent = value;
}

const NOTE_SECONDS = 4.5;
/** More notes at the same time would hide the road. */
const MOST_NOTES = 3;
/** A hint stays for this time at least, so that it can be read. */
const HINT_SECONDS = 0.7;
/** In the real test, the words of the examiner disappear after this time. The key for hearing them again also shows them again. */
const WORDS_SECONDS = 9;

const minutes = (time: number) => `${Math.floor(time / 60)}:${String(Math.floor(time % 60)).padStart(2, '0')}`;

/** The displays during the drive: examiner, faults, hints and a small dashboard. */
export class Hud {
  private shownFaults = 0;
  private notes: { item: HTMLElement; left: number }[] = [];
  private hint: Advice | null = null;
  private hintFor = 0;
  /** Without help, the screen shows only what the examiner says. */
  private help = true;
  private english = true;
  private said: Exam['lastSpeech'] | null = null;
  private saidFor = 0;

  constructor(private onFault: () => void) {}

  reset(help = true, english = true) {
    this.help = help;
    this.english = english;
    this.said = null;
    this.repeat();
    this.shownFaults = 0;
    this.notes = [];
    $('notes').replaceChildren();
    this.showHint(null);
  }

  setEnglish(english: boolean) {
    this.english = english;
  }

  /** The examiner says the last sentence again. */
  repeat() {
    this.saidFor = 0;
  }

  update(dt: number, drive: Drive, driver: Driver, withHints: boolean) {
    // Keep the glass clear throughout a mirror or shoulder check.
    $('hint').classList.toggle('glancing', driver.mirror || !!driver.look);
    this.showDashboard(drive);
    this.showExaminer(dt, drive.exam, drive.mode === 'free' && !withHints);
    if (this.help && withHints && drive.town.network.onRoad(drive.car)) {
      const { link, along, right } = drive.town.network.linkOf(drive.car, drive.car.heading);
      const guide = roadStudy(link, along, right, drive.exam.plan);
      $('roadStudy').textContent = [nameOn(link, along), guide?.title, guide?.detail].filter(Boolean).join(' · ');
    } else $('roadStudy').textContent = '';
    if (this.help) this.showFaults(dt, drive.exam.faults);
    this.hintFor += dt;
    if (this.hintFor < HINT_SECONDS) return;
    this.showHint(this.help && withHints ? adviceFor(drive.exam, drive.car, driver, drive.pedestrians, drive.traffic.cars) : null);
  }

  private showDashboard({ car, indicator, lights, town, wipers }: Drive) {
    const kmh = displayedKmh(car.speed);
    const limit = town.network.limitAt(car);
    dashboardText('speed', String(kmh));
    $('dash').classList.toggle('over', this.help && isSpeeding(car.speed, limit));
    dashboardText('limit', String(limit));
    const box = car.manual;
    const display = $('manualDash');
    if (display.hidden !== !box) display.hidden = !box;
    if (box) {
      dashboardText('manualGear', gearLabel(box.gear));
      $('clutchTravel').style.width = `${Math.round(box.clutch * 100)}%`;
      const status = $('shiftStatus');
      const message = box.stalled ? t('Engine stalled · {clutch} + {restart}', { clutch: keyboard.label('clutch'), restart: keyboard.label('restart') }) : box.remaining > 0 ? t(box.warning) : '';
      if (status.textContent !== message) status.textContent = message;
    }
    dashboardText('gear', box ? gearLabel(box.gear) : car.reverse ? 'R' : car.handbrake && kmh === 0 ? 'P' : car.motion && kmh > 0 ? 'D' + car.motion.gear : 'D');
    const lamps = {
      handbrake: !!car.handbrake, abs: car.abs !== undefined, lights, wipers,
      left: indicator.lit && indicator.side < 0, right: indicator.lit && indicator.side > 0,
    };
    for (const [id, on] of Object.entries(lamps)) $(id).classList.toggle('on', on);
  }

  private showExaminer(dt: number, exam: Exam, quietDrive: boolean) {
    if (exam.lastSpeech !== this.said) {
      this.said = exam.lastSpeech;
      this.repeat();
    }
    this.saidFor += dt;
    $('say').classList.toggle('over', (!this.help || quietDrive) && this.saidFor > WORDS_SECONDS);
    $('sayDe').textContent = exam.lastSpeech.de;
    $('sayEn').textContent = this.english && language() !== 'de' ? exam.lastSpeech.en : '';
    $('arrow').textContent = this.help && exam.plan?.announced ? (exam.plan.ringExit ? `↺${exam.plan.ringExit}` : ARROWS[exam.plan.turn]) : '';
    $('progress').textContent =
      !this.help ? '' : exam.isPullingOver ? t('Final stop') : exam.mode === 'exam' ? t('{stage} · {now} of {all} min', { stage: STAGES[exam.stages.current][language()], now: minutes(exam.drivingTime), all: minutes(exam.stages.seconds) })
        : exam.mode === 'training' ? (exam.totalRounds > 1 ? t('Round {n} of {all}', { n: Math.min(exam.rounds + 1, exam.totalRounds), all: exam.totalRounds }) : t('Training')) : t('Free drive');
    $('taskHelp').textContent = this.help && exam.task && exam.task.state !== 'coming' ? t(TASKS[exam.task.id].help) : '';
  }

  private showHint(advice: Advice | null) {
    if (advice === this.hint) return;
    this.hint = advice;
    this.hintFor = 0;
    $('hint').classList.toggle('on', !!advice);
    if (!advice) return;
    this.refreshHintKey();
    $('hintText').textContent = t(HINTS[advice].text);
  }

  refreshHintKey() {
    const key = this.hint ? HINTS[this.hint].key : undefined;
    $('hintKey').textContent = key === undefined ? '' : keyboard.label(key);
  }

  private showFaults(dt: number, faults: readonly Fault[]) {
    for (const fault of faults.slice(this.shownFaults)) {
      const item = element('li', '');
      item.classList.toggle('serious', fault.serious);
      item.append(element('small', fault.serious ? 'Serious fault' : fault.weight > 1 ? 'Minor fault, counts more' : 'Minor fault'), element('b', fault[language()]));
      if (language() !== 'de') {
        item.append(element('span', fault.de));
        item.lastElementChild!.setAttribute('lang', 'de');
      }
      $('notes').append(item);
      this.notes.push({ item, left: NOTE_SECONDS });
      this.onFault();
    }
    this.shownFaults = faults.length;
    for (const note of this.notes) note.left -= dt;
    while (this.notes.length && (this.notes[0].left <= 0 || this.notes.length > MOST_NOTES)) this.notes.shift()!.item.remove();
  }
}
