import { assessed, coverage } from '../learning/coverage';
import { COMPETENCIES, GRADES, type Competency } from '../exam/competencies';
import { STAGES } from '../exam/stages';
import { TASKS } from '../exam/tasks';
import type { DriveRecord } from './record';

const escape = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export const clock = (time: number) => `${Math.floor(time / 60)}:${String(Math.floor(time % 60)).padStart(2, '0')}`;

export const RESULT_TEXT: Record<DriveRecord['result'], string> = {
  active: 'Not finished', passed: 'Bestanden (passed)', failed: 'Nicht bestanden (not passed)', cancelled: 'Ended early', 'free-ended': 'Free drive', trained: 'Exercise finished',
};
export const KIND_TEXT: Record<DriveRecord['session']['kind'], string> = {
  exam: 'Test', practice: 'Practice test', free: 'Free drive', route: 'Route', junction: 'Difficult place', task: 'Driving exercise',
};
export const titleOf = ({ session }: DriveRecord) => session.title || KIND_TEXT[session.kind];

/** A complete page with the report of one drive, for printing or for the instructor. It needs no other file. */
export function reportPage(d: DriveRecord) {
  const row = (cells: string[], tag = 'td') => `<tr>${cells.map((c) => `<${tag}>${c}</${tag}>`).join('')}</tr>`;
  const areas = (Object.keys(COMPETENCIES) as Competency[]).map((a) => {
    const { grade, weight } = d.areas[a];
    const { de, en } = COMPETENCIES[a];
    return row([`<b lang="de">${de}</b><br>${en}`, assessed(a, weight, d.encounters) ? `${GRADES[grade].de} (${GRADES[grade].en})` : 'Not assessed', String(weight)]);
  });
  const faults = d.faults.map((f, n) => row([
    `${n + 1}`, clock(f.time), `<b>${escape(f.en)}</b><br><span lang="de">${escape(f.de)}</span>`, escape(f.street) || '–', `${f.kmh} km/h (limit ${f.limit})`,
    f.serious ? 'serious' : `minor, ${f.weight}`, `${escape(f.happened)}<br><i>${escape(f.right)}</i>`,
  ]));
  const stages = d.stages.map((s) => row([`<b lang="de">${STAGES[s.id].de}</b><br>${STAGES[s.id].en}`, `${clock(s.from)} – ${clock(s.to)}`, String(d.faults.filter((f) => f.time >= s.from && f.time < s.to).length)]));
  const tasks = d.tasks.map((t) => row([TASKS[t.id].en, t.passed ? 'done' : 'not done', escape(t.notes.join(' '))]));
  const table = (title: string, head: string[], rows: string[]) => (rows.length ? `<h2>${title}</h2><table>${row(head, 'th')}${rows.join('')}</table>` : '');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Driving report ${escape(d.date.slice(0, 10))}</title><style>
body{font:15px/1.45 system-ui,sans-serif;color:#10202e;max-width:60rem;margin:2rem auto;padding:0 1rem}h2{margin:1.6rem 0 .4rem;font-size:1.15rem}
table{border-collapse:collapse;width:100%}th,td{border:1px solid #c4cbce;padding:.4rem .55rem;text-align:left;vertical-align:top}th{background:#eef1f0}@media print{body{margin:0}tr{break-inside:avoid}}
</style></head><body><h1>${escape(titleOf(d))}: ${RESULT_TEXT[d.result]}</h1>
<p>${escape(new Date(d.date).toLocaleString('en-GB'))} · ${escape(d.place)} · ${d.conditions.daytime}, ${d.conditions.weather}<br>
${clock(d.seconds)} min · ${(d.metres / 1000).toFixed(1)} km · ${d.junctions} junctions · ${d.faults.length} faults</p>
${d.encounters ? table('Encountered during the drive', ['Skill', 'Encounters'], coverage(d.encounters).map(r => row([r.name, r.count ? String(r.count) : 'Not assessed']))) : ''}
${table('Areas', ['Area', 'Judgement', 'Weight of faults'], areas)}
${table('Parts of the test', ['Part', 'Time', 'Faults'], stages)}
${table('Exercises', ['Exercise', 'Result', 'Details'], tasks)}
${table('Faults', ['', 'Time', 'Fault', 'Street', 'Speed', 'Counts as', 'What happened, and what was right'], faults) || '<h2>Faults</h2><p>None.</p>'}
<p><small>This report comes from a driving simulator. It does not replace the judgement of a driving instructor or an examiner.</small></p></body></html>`;
}
