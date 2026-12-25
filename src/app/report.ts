import { explain, type Exam, type Fault } from '../core/exam';
import { $, element } from './dom';
import { FaultMap } from './FaultMap';

export function verdict(exam: Exam) {
  if (exam.mode === 'free') return { title: 'Drive finished', text: '', look: '' };
  if (exam.result === 'failed') return { title: 'Nicht bestanden', text: 'Not passed', look: 'bad' };
  if (exam.result !== 'passed') return { title: 'Prüfung abgebrochen', text: 'Exam ended before completion.', look: '' };
  return { title: 'Bestanden', text: 'Passed. Well done!', look: 'good' };
}

function summary(exam: Exam) {
  const count = exam.faults.length;
  return `${exam.passed} junctions · ${clock(exam.time)} min · ${count} ${count === 1 ? 'fault' : 'faults'}`;
}

const clock = (time: number) => `${Math.floor(time / 60)}:${String(Math.floor(time % 60)).padStart(2, '0')}`;

/** The result page: all faults in their order, a map with their places, and what was right */
export class Report {
  private readonly map = new FaultMap($<HTMLCanvasElement>('faultMap'), (fault) => this.choose(fault));
  private items = new Map<Fault, HTMLButtonElement>();

  constructor() {
    $('replayAll').onclick = () => this.choose(null);
    $('replayPlay').onclick = () => this.showPlaying(this.map.togglePlaying());
  }

  show(exam: Exam) {
    const { title, text, look } = verdict(exam);
    $('verdict').textContent = title;
    $('verdict').className = look;
    $('verdictEn').textContent = text;
    $('summary').textContent = summary(exam);
    $('faultsHelp').hidden = !exam.faults.length;
    this.items = new Map(exam.faults.map((fault, n) => [fault, this.button(fault, n + 1)]));
    const rows = [...this.items].map(([fault, button]) => {
      const row = element('li', '');
      row.classList.toggle('serious', fault.serious);
      row.append(button);
      return row;
    });
    $('faults').replaceChildren(...(rows.length ? rows : [element('li', 'No faults.')]));
    this.map.open(exam);
    this.choose(null);
  }

  /** The replay does not run on behind other screens. */
  close() {
    this.map.close();
  }

  private button(fault: Fault, number: number) {
    const button = element('button', '') as HTMLButtonElement;
    const de = element('span', fault.de);
    de.lang = 'de';
    button.append(element('i', String(number)), element('b', fault.en), de);
    button.onclick = () => this.choose(fault);
    return button;
  }

  /** Shows one fault, or with null the whole route. */
  private choose(fault: Fault | null) {
    for (const [other, button] of this.items) button.setAttribute('aria-pressed', String(other === fault));
    $('replay').classList.toggle('overview', !fault);
    this.map.show(fault);
    this.showPlaying(this.map.isPlaying);
    $('faultMap').setAttribute('aria-label', fault ? `Replay of the fault: ${fault.en}` : 'Map of your drive with the places of all faults');
    if (!fault) return;
    this.items.get(fault)!.scrollIntoView({ block: 'nearest' });
    const { happened, right } = explain(fault);
    const { link, speed } = fault.place;
    $('explainTitle').textContent = fault.en;
    $('explainPlace').textContent = [link.road.name, `${clock(fault.time)} min`, `${Math.round(Math.abs(speed) * 3.6)} km/h`].filter(Boolean).join(' · ');
    $('explainHappened').textContent = happened;
    $('explainRight').textContent = right;
    // On a small screen, the map is below the list.
    $('replay').scrollIntoView({ block: 'nearest' });
  }

  private showPlaying(isPlaying: boolean) {
    $('replayPlay').textContent = isPlaying ? 'Pause' : 'Play';
  }
}
