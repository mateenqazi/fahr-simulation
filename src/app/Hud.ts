import { EXAM_JUNCTIONS, type Exam, type Fault } from '../core/exam';
import type { Turn } from '../core/town';
import { $ } from './dom';
import type { Drive } from './Drive';

const ARROWS: Record<Turn, string> = { straight: '↑', right: '↱', left: '↰' };
const MESSAGE_SECONDS = 4;

/** The displays during the drive: examiner, faults and dashboard. */
export class Hud {
  private shownFaults = 0;
  private messageLeft = 0;

  constructor(private onFault: () => void) {}

  reset() {
    this.shownFaults = 0;
    this.messageLeft = 0;
    $('toast').classList.remove('on');
  }

  update(dt: number, drive: Drive) {
    this.showDashboard(drive);
    this.showExaminer(drive.exam);
    this.showFaults(dt, drive.exam.faults);
  }

  private showDashboard({ car, indicator, lights, town, wipers }: Drive) {
    const kmh = Math.round(Math.abs(car.speed) * 3.6);
    const limit = town.network.limitAt(car);
    $('speed').textContent = String(kmh);
    $('speed').classList.toggle('over', kmh > limit + 4);
    $('limit').textContent = String(limit);
    $('gear').textContent = car.reverse ? 'R' : 'D';
    $('lights').classList.toggle('on', lights);
    $('wipers').classList.toggle('on', wipers);
    $('abs').classList.toggle('on', car.abs !== undefined);
    $('left').classList.toggle('on', indicator.lit && indicator.side < 0);
    $('right').classList.toggle('on', indicator.lit && indicator.side > 0);
  }

  private showExaminer(exam: Exam) {
    $('sayDe').textContent = exam.lastSpeech.de;
    $('sayEn').textContent = exam.lastSpeech.en;
    $('arrow').textContent = exam.plan?.announced ? ARROWS[exam.plan.turn] : '';
    $('progress').textContent =
      exam.mode === 'exam' ? `Junction ${Math.min(exam.passed + 1, EXAM_JUNCTIONS)} of ${EXAM_JUNCTIONS}` : 'Free drive';
  }

  private showFaults(dt: number, faults: readonly Fault[]) {
    if (faults.length > this.shownFaults) {
      const fault = faults[faults.length - 1];
      this.shownFaults = faults.length;
      this.messageLeft = MESSAGE_SECONDS;
      $('toastDe').textContent = fault.de;
      $('toastEn').textContent = fault.en;
      $('toast').classList.toggle('serious', fault.serious);
      $('toast').classList.add('on');
      this.onFault();
    }
    this.messageLeft -= dt;
    if (this.messageLeft <= 0) $('toast').classList.remove('on');
  }
}
