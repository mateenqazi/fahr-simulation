import type { Exam, Fault } from '../core/exam';
import { $, element } from './dom';

export function verdict(exam: Exam) {
  if (exam.mode === 'free') return { title: 'Drive finished', text: '', look: '' };
  if (exam.result === 'failed') return { title: 'Nicht bestanden', text: 'Not passed', look: 'bad' };
  if (exam.result !== 'passed') return { title: 'Prüfung abgebrochen', text: 'Exam ended before completion.', look: '' };
  return { title: 'Bestanden', text: 'Passed. Well done!', look: 'good' };
}

function summary(exam: Exam) {
  const minutes = Math.floor(exam.time / 60);
  const seconds = String(Math.floor(exam.time % 60)).padStart(2, '0');
  const count = exam.faults.length;
  return `${exam.passed} junctions · ${minutes}:${seconds} min · ${count} ${count === 1 ? 'fault' : 'faults'}`;
}

/** The same faults together, serious ones first. */
function grouped(faults: readonly Fault[]) {
  const groups = new Map<string, { fault: Fault; count: number }>();
  for (const fault of faults) {
    const group = groups.get(fault.id);
    if (group) group.count++;
    else groups.set(fault.id, { fault, count: 1 });
  }
  return [...groups.values()].sort((a, b) => Number(b.fault.serious) - Number(a.fault.serious));
}

function faultItem({ fault, count }: { fault: Fault; count: number }) {
  const item = element('li', '');
  if (fault.serious) item.className = 'serious';
  item.append(element('b', fault.de + (count > 1 ? ` (${count}×)` : '')), element('span', fault.en));
  return item;
}

/** Fills the result page. */
export function fillReport(exam: Exam) {
  const { title, text, look } = verdict(exam);
  $('verdict').textContent = title;
  $('verdict').className = look;
  $('verdictEn').textContent = text;
  $('summary').textContent = summary(exam);
  const items = grouped(exam.faults).map(faultItem);
  $('faults').replaceChildren(...(items.length ? items : [element('li', 'No faults.')]));
}
