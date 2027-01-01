import { displayedKmh } from '../core/car/speed';
import { topics, type Topic } from '../core/learning/topics';
import { decisionLines, reviewLine, ruleSource } from '../core/exam/feedback';
import { count as plural, language, t } from '../i18n';
import { assessed, coverage, evidenceSummary } from '../core/learning/coverage';
import { nameOn } from '../core/town';
import { COMPETENCIES, explain, GRADES, judge, MAX_MINOR, STAGES, TASKS, type Exam, type Fault } from '../core/exam';
import { SITUATIONS, type Situation } from '../core/exam/situations';
import { $, element, h } from './dom';
import { FaultMap } from './FaultMap';

export function verdict(exam: Exam) {
  if (exam.continuing) return { title: 'Ungraded practice finished', text: 'This review includes the whole drive. Your original exam result is unchanged.', look: '' };
  if (exam.mode === 'free') return { title: 'Drive finished', text: '', look: '' };
  if (exam.mode === 'training') return exam.result === 'trained' ? { title: 'Übung beendet', text: 'Exercise finished.', look: 'good' } : { title: 'Exercise ended early', text: '', look: '' };
  if (exam.result === 'failed') {
    // The list below may be longer than its place: the reason has to stand here.
    const serious = exam.faults.find((f) => f.serious);
    return { title: 'Nicht bestanden', text: `Not passed: ${serious?.en ?? (exam.weight > MAX_MINOR ? `the minor faults together weigh more than ${MAX_MINOR}` : `${weakAreas(exam)}: not sufficient`)}.`, look: 'bad' };
  }
  if (exam.result === 'insufficient') return { title: 'Insufficient evidence', text: 'No pass or fail. Repeat the test with reliable observation controls.', look: '' };
  if (exam.result !== 'passed') return { title: 'Prüfung abgebrochen', text: 'Exam ended before completion.', look: '' };
  return { title: 'Bestanden', text: 'Passed. Well done!', look: 'good' };
}

const weakAreas = (exam: Exam) => judge(exam.faults).filter((j) => j.grade === 'insufficient').map((j) => COMPETENCIES[j.area].en).join(', ');

/** What the buttons of the result do */
export interface ReportActions {
  save(): void;
  topic(index: number): Topic | undefined;
  train(topic: Topic): void;
  /** Drives to the place of a fault, given by its number */
  practise(fault: number): void;
}

function summary(exam: Exam) {
  const count = exam.faults.length;
  const gaps = gapsIn(exam);
  return `${exam.passed} junctions · ${clock(exam.time)} min · ${count} ${count === 1 ? 'fault' : 'faults'}${gaps ? ` · ${gaps} ${gaps === 1 ? 'look' : 'looks'} not judged, because the camera was not sure` : ''}`;
}

/** Looks that seemed to be missing while the camera of the player gave no reliable picture */
export const gapsIn = (exam: Pick<Exam, 'unproven'>) => Object.values(exam.unproven).reduce((sum, n) => sum + n, 0);

const clock = (time: number) => `${Math.floor(time / 60)}:${String(Math.floor(time % 60)).padStart(2, '0')}`;

/** The result page: all faults in their order, a map with their places, and what was right */
export class Report {
  private readonly map = new FaultMap($<HTMLCanvasElement>('faultMap'), (fault) => this.choose(fault, true));
  private items = new Map<Fault, HTMLButtonElement>();
  private actions: ReportActions | null = null;

  constructor() {
    $('replayPrev').onclick = () => { this.map.stepFrame(-1); this.showPlaying(false); };
    $('replayNext').onclick = () => { this.map.stepFrame(1); this.showPlaying(false); };
    $('replaySlow').onclick = () => {
      this.map.slow = !this.map.slow;
      $('replaySlow').setAttribute('aria-pressed', String(this.map.slow));
    };
    $('compareStop').onclick = () => {
      const enabled = !!$('comparisonKey').hidden;
      $('comparisonKey').hidden = !enabled;
      $('compareStop').setAttribute('aria-pressed', String(enabled));
      this.map.compare(enabled);
    };
    $('replayAll').onclick = () => this.choose(null);
    $('replayPlay').onclick = () => this.showPlaying(this.map.togglePlaying());
    // In a narrow window, the page moves to the map when a fault is chosen. The second click of a double-click would then
    // hit something else, for example "Drive again", and the result would be lost.
    $('report').addEventListener('click', (e) => e.detail > 1 && e.stopPropagation(), true);
  }

  show(exam: Exam, actions: ReportActions | null = null, situations: readonly Situation[] = []) {
    this.actions = actions;
    $('saveReport').onclick = () => actions?.save();
    $('saveReport').hidden = $('sameAgain').hidden = !actions;
    this.showDetails(exam, situations);
    const { title, text, look } = verdict(exam);
    $('verdict').textContent = t(title);
    $('verdict').className = look;
    $('verdictEn').textContent = t(text);
    $('summary').textContent = [t(summary(exam)), evidenceSummary(exam.encounters.counts, exam.uncertainLooks, language())].join(' · ');
    $('contactReviews').hidden = !exam.reviewedContacts.length;
    $('contactReviews').replaceChildren(...exam.reviewedContacts.map(c => element('p', reviewLine(c, language()))));
    $('faultsHelp').hidden = !exam.faults.length;
    this.items = new Map(exam.faults.map((fault, n) => [fault, this.button(fault, n + 1)]));
    const rows = [...this.items].map(([fault, button]) => {
      const row = element('li', '');
      row.classList.toggle('serious', fault.serious);
      row.append(button);
      return row;
    });
    $('faults').replaceChildren(...(rows.length ? rows : [element('li', 'No faults.')]));
    // The browser remembers how far the last result was scrolled.
    $('faults').scrollTop = $('report').scrollTop = 0;
    this.map.open(exam);
    this.choose(null);
  }

  /** The replay does not run on behind other screens. */
  close() {
    this.map.close();
  }

  /** The five areas, the parts of a test and the exercises */
  private showDetails(exam: Exam, situations: readonly Situation[]) {
    const counts = exam.encounters.counts;
    const rows = coverage(counts);
    $<HTMLDetailsElement>('coverage').open = false;
    $('encounterList').replaceChildren(
      h('p', {}, 'Counts show exposure, not successful attempts.'),
      ...rows.filter(r => r.count).map(r => h('div', {}, t(r.name) + ' · ' + r.count)),
      h('p', {}, t('Not assessed — {list}', { list: rows.filter(r => !r.count).map(r => t(r.name)).join(', ') || t('none') })));
    const areas = exam.time < 20 ? [] : judge(exam.faults).map(({ area, grade, weight }) =>
      h('li', { class: grade }, h('span', {}, COMPETENCIES[area][language()], language() === 'de' ? null : h('small', { lang: 'de' }, COMPETENCIES[area].de)), h('b', {}, assessed(area, weight, counts, gapsIn(exam)) ? GRADES[grade].en : 'Not assessed')));
    $('areas').replaceChildren(...areas);
    const stages = exam.mode !== 'exam' ? [] : exam.stages.log.filter((s) => s.to > s.from).map((s) => {
      const count = exam.faults.filter((f) => f.time >= s.from && f.time < s.to).length;
      return h('li', {}, `${STAGES[s.id][language()]}: ${clock(s.to - s.from)} min${count ? `, ${plural(count, '{n} fault', '{n} faults')}` : ''}`);
    });
    const tasks = exam.taskResults.map((task) => h('li', { class: task.passed ? 'veryGood' : 'insufficient' }, `${TASKS[task.id][language()]}: ${t(task.passed ? 'done' : 'not done')}. ${task.notes.map((note) => t(note)).join(' ')}`));
    // Only what really happened; how it was driven stands in the list of faults.
    const met = situations.filter((s) => s.state === 'met').sort((a, b) => a.time! - b.time!)
      .map((s) => h('li', {}, `Met at ${clock(s.time!)}: ${SITUATIONS[s.id][language()]}`));
    $('stages').replaceChildren(...stages, ...tasks, ...met);
  }

  private button(fault: Fault, number: number) {
    const button = element('button', '') as HTMLButtonElement;
    const de = element('span', fault.de);
    de.lang = 'de';
    button.append(element('i', String(number)), element('b', fault[language()]), ...(language() === 'de' ? [] : [de]));
    button.onclick = () => this.choose(fault);
    return button;
  }

  /** Shows one fault, or with null the whole route. */
  private choose(fault: Fault | null, isFromMap = false) {
    for (const [other, button] of this.items) button.setAttribute('aria-pressed', String(other === fault));
    $('replay').classList.toggle('overview', !fault);
    this.map.show(fault);
    this.showPlaying(this.map.isPlaying);
    $('faultMap').setAttribute('aria-label', t(fault ? `Replay of the fault: ${fault.en}` : 'Map of your drive with the places of all faults'));
    if (!fault) return;
    // Whoever clicks on the list sees the fault there already: nothing should move under the mouse.
    if (isFromMap) this.items.get(fault)!.scrollIntoView({ block: 'nearest' });
    $('practisePlace').hidden = !this.actions;
    const index = [...this.items.keys()].indexOf(fault);
    $('practisePlace').onclick = () => this.actions?.practise(index);
    const topic = this.actions?.topic(index);
    $('trainTopic').hidden = !topic;
    $('trainTopic').textContent = topic ? t('Practise this skill') + ' · ' + t(topics[topic]) : '';
    $('trainTopic').onclick = () => topic && this.actions?.train(topic);
    $('comparisonKey').hidden = true;
    $('compareStop').hidden = !this.map.canCompare;
    $('compareStop').setAttribute('aria-pressed', 'false');
    $<HTMLDetailsElement>('decision').open = false;
    const lines = fault.decision ? decisionLines(fault.decision, language()) : [];
    lines.unshift(t(fault.serious ? 'serious' : `minor, ${fault.weight}`));
    $('measurements').replaceChildren(...lines.map(text => element('li', text)));
    const { happened, right } = explain(fault);
    const { link, speed, time } = fault.place;
    $('explainTitle').textContent = t(fault.en);
    $('explainPlace').textContent = [nameOn(link, link.path.project(fault.place).along), `${clock(time)} min`, `${displayedKmh(speed)} km/h`].filter(Boolean).join(' · ');
    $('explainHappened').textContent = t(happened);
    $('explainRight').textContent = t(right);
    const source = ruleSource(fault.id);
    if (source) $('measurements').append(h('li', {}, h('a', { href: source.url, target: '_blank', rel: 'noopener noreferrer' }, source.label)));
    // In a narrow window, the map is below the list.
    if ($('replay').offsetTop > $('result').offsetTop) $('replay').scrollIntoView({ block: 'nearest' });
  }

  private showPlaying(isPlaying: boolean) {
    $('replayPlay').textContent = t(isPlaying ? 'Pause' : 'Play');
  }
}
