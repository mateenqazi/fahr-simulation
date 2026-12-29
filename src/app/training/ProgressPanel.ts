import { locale, language, t } from '../../i18n';
import { COMPETENCIES, GRADES, type Competency } from '../../core/exam';
import { clock, mistakesOf, progressOf, recommend, reportPage, RESULT_TEXT, titleOf, weakestArea, type DriveRecord, type Mistake, type Recommendation, type SavedFault } from '../../core/progress';
import { mapOf } from '../../core/routing';
import { junctionSession, type Session } from '../../core/session';
import { spotAt, type Town } from '../../core/town';
import { h } from '../dom';
import { routeFor } from './RoutePanel';
import { download, store } from './store';

const AREAS = Object.keys(COMPETENCIES) as Competency[];
const MOST_MISTAKES = 12;
const day = (iso: string) => new Date(iso).toLocaleDateString(locale(), { day: 'numeric', month: 'short', year: 'numeric' });

/** The drive to the place of an old fault; null when nobody can drive there on the present map */
export function sessionFor(town: Town, fault: SavedFault): Session | null {
  const spot = spotAt(town, fault, fault.heading);
  const exit = fault.exit ? spotAt(town, fault.exit, fault.exit.heading)?.link : undefined;
  return spot && junctionSession(town, spot.link, exit, `Again: ${fault.street || 'difficult place'}`);
}

export const saveReport = (record: DriveRecord) => download(`driving-report-${record.date.slice(0, 16).replace(/[:T]/g, '-')}.html`, reportPage(record, { t, locale: locale(), language: language() }), 'text/html');

/** History, course, mistakes and what to practise next */
export class ProgressPanel {
  readonly root = h('div', { class: 'progressPanel' });

  constructor(private readonly town: Town, private readonly drive: (session: Partial<Session> & Pick<Session, 'kind'>) => void) {}

  shown() {
    const records = store.drives();
    const { root } = this;
    const next = h('section', {}, h('h3', {}, 'What to practise next'), h('div', { class: 'cards' }, ...recommend(records).map((r) => this.card(r))));
    if (!records.length) return root.replaceChildren(next, h('p', {}, 'After your first drive, your results, mistakes and progress appear here. They stay in this browser and are not sent anywhere.'));
    const p = progressOf(records);
    const stat = (value: string, name: string) => h('div', { class: 'stat' }, h('b', {}, value), name);
    const weak = weakestArea(records);
    root.replaceChildren(
      h('div', { class: 'stats' }, stat(String(p.drives), 'drives'), stat(`${p.minutes}`, 'minutes'), stat(`${p.kilometres}`, 'kilometres'), stat(p.tests ? `${p.passed} of ${p.tests}` : '–', 'tests passed')),
      next,
      h('section', {}, h('h3', {}, 'Progress in each area'),
        h('p', {}, [p.change === null ? 'After eight longer drives, you see here how you change.' : p.change > 0.1 ? `Your last drives were better: ${p.change.toFixed(1)} points more.` : p.change < -0.1 ? `Your last drives were weaker: ${Math.abs(p.change).toFixed(1)} points less.` : 'Your last drives were as good as the ones before.',
          weak ? ` Most faults: ${COMPETENCIES[weak].en}.` : ''].join('')), this.course(p.course)),
      h('section', {}, h('h3', {}, 'Saved mistakes'), this.mistakes(mistakesOf(records))),
      h('section', {}, h('h3', {}, 'All drives'), h('ul', { class: 'history' }, ...records.map((d) => this.row(d))),
        h('button', { class: 'second', onclick: () => {
          if (!confirm(t('Delete all {n} drives, mistakes and results in this browser? This cannot be undone.', { n: records.length }))) return;
          store.clearDrives();
          this.shown();
        } }, 'Delete all drives')),
    );
  }

  private card(r: Recommendation) {
    const start = () => {
      if (r.kind === 'task') return this.drive({ kind: 'task', task: r.task, repeat: 3, title: r.title });
      if (r.kind === 'test') return this.drive({ kind: 'exam', minutes: r.minutes });
      if (r.kind === 'preparation') return this.drive({ kind: 'practice', preparation: true });
      if (r.kind === 'junction') return this.repeat(r.mistake.fault);
      this.drive({ kind: 'route', route: routeFor(this.town, r.requirements, r.title, null, 1200).route, title: r.title });
    };
    const isElsewhere = r.kind === 'junction' && r.mistake.drive.session.map !== mapOf(this.town);
    return h('div', { class: 'tile' }, h('b', {}, r.title), h('p', {}, r.why), h('button', { onclick: start, disabled: isElsewhere }, 'Practise'));
  }

  private repeat(fault: SavedFault) {
    const session = sessionFor(this.town, fault);
    if (session) this.drive(session);
    else alert(t('This place does not exist on the present map any more.'));
  }

  private mistakes(list: Mistake[]) {
    if (!list.length) return h('p', {}, 'No mistakes so far.');
    return h('ul', { class: 'mistakes' }, ...list.slice(0, MOST_MISTAKES).map(({ fault, drive, count, last }) => {
      const isHere = drive.session.map === mapOf(this.town);
      return h('li', { class: fault.serious ? 'serious' : '' },
        h('div', {}, h('b', {}, fault.en), h('small', {}, [fault.street, count > 1 ? `${count} times` : '', day(last)].filter(Boolean).join(' · ')), h('span', {}, fault.right)),
        h('button', { class: 'second', disabled: !isHere, title: isHere ? '' : 'Choose the place of this drive in the menu first.', onclick: () => this.repeat(fault) }, 'Drive there'));
    }));
  }

  private row(d: DriveRecord) {
    const isHere = d.session.map === mapOf(this.town);
    return h('li', { class: d.result },
      h('div', {}, h('b', {}, `${titleOf(d)}: ${RESULT_TEXT[d.result]}`), h('small', {}, `${day(d.date)} · ${d.place} · ${clock(d.seconds)} min · ${d.faults.length} faults`)),
      h('button', { class: 'second', onclick: () => saveReport(d) }, 'Report'),
      h('button', { class: 'second', disabled: !isHere, title: isHere ? 'The same traffic, obstacles and directions' : 'Choose the place of this drive in the menu first.', onclick: () => this.drive(d.session) }, 'Same drive again'));
  }

  /** One row for each area, one column for each drive: from red (1 point) to green (4 points), always with the number */
  private course(course: ReturnType<typeof progressOf>['course']) {
    const last = course.slice(-14);
    if (!last.length) return h('p', {}, 'Drives of at least one minute appear here.');
    const grade = (points: number) => Object.values(GRADES).find((g) => g.points === points)!;
    return h('div', { class: 'tableFrame' }, h('table', { class: 'course' },
      h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Area'), ...last.map((c) => h('th', { scope: 'col' }, new Date(c.date).toLocaleDateString(locale(), { day: 'numeric', month: 'numeric' }))))),
      h('tbody', {}, ...AREAS.map((a) => h('tr', {}, h('th', { scope: 'row' }, COMPETENCIES[a].en),
        ...last.map((c) => !c.points[a] ? h('td', { title: 'Not assessed' }, '—') : h('td', { class: `points${c.points[a]}`, title: `${COMPETENCIES[a][language()]}: ${grade(c.points[a])[language()]}` }, String(c.points[a])))))),
    ), h('small', {}, '4 very good · 3 good · 2 sufficient · 1 not sufficient · — not assessed'));
  }
}
