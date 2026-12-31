import { COMPETENCIES, type Competency } from '../exam/competencies';
import { keys, topics, type Evidence } from './topics';

export function coverage(counts: Evidence) {
  return keys.map(k => ({ name: topics[k], count: counts[k] ?? 0 }));
}

/** Positive feedback needs evidence. Faults are always displayed and still count. */
export function assessed(area: Competency, weight: number, counts?: Evidence, uncertainLooks = 0) {
  if (area === 'observation' && !weight && uncertainLooks > 0) return false;
  if (!counts || weight > 0) return true;
  switch (area) {
    case 'communication': return !!(counts.left || counts.right || counts.roundabout || counts.yield || counts.rightFirst);
    case 'observation': return !!(counts.observation || counts.stop || counts.light || counts.zebra || counts.cyclist);
    case 'control': return !!(counts.parallel || counts.bay || counts.hill || counts.turnAround || counts.emergency);
    case 'positioning': return !!(counts.left || counts.right || counts.lanes || counts.roundabout);
    case 'speed': return !!(counts.zone30 || counts.fast || counts.light || counts.stop || counts.zebra);
  }
}

/** Exposure, not a pass probability. Never convert an unobserved skill into a positive grade. */
export function scopeOf(counts: Evidence, uncertainLooks: number) {
  const areas = Object.keys(COMPETENCIES) as Competency[];
  const missing = areas.filter(area => !assessed(area, 0, counts, uncertainLooks));
  return { missing, total: areas.length, covered: areas.length - missing.length };
}

export function evidenceSummary(counts: Evidence, gaps: number, language: 'de' | 'en') {
  const { missing, covered, total } = scopeOf(counts, gaps);
  const text = language === 'de' ? `Beobachtbare Bereiche: ${covered}/${total}` : `Areas with evidence: ${covered}/${total}`;
  if (!missing.length) return text;
  return text + (language === 'de' ? ' · Begrenzte Nachweise: ' : ' · Limited evidence: ') +
    missing.map(a => COMPETENCIES[a][language]).join(', ');
}
