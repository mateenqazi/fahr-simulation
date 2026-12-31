import type { DriveRecord } from '../progress/record';
import { keys, topicFor } from './topics';

export function learningPlan(records: readonly DriveRecord[]) {
  // A repeated junction in one drive counts as one session, not three independent wins.
  const recent = [...records].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 30);
  return keys.map(topic => {
    let count = 0, sessions = 0, setbacks = 0, streak = 0, weight = 0;
    for (const drive of recent) {
      const n = drive.encounters?.[topic] ?? 0;
      const faults = drive.faults.filter(f => (f.topic ?? topicFor(f.id)) === topic);
      const missed = drive.tasks.some(t => t.id === topic && !t.passed);
      if (!n && !faults.length && !missed) continue;
      if (topic === 'observation' && drive.uncertainLooks && !faults.length) continue;
      count += n;
      if (faults.length || missed) {
        weight += (missed || faults.some(f => f.serious) ? 4 : 2) * 0.6 ** sessions;
        setbacks++;
      } else if (!setbacks) streak++;
      sessions++;
    }
    const status = !sessions ? 'Not assessed' : streak >= 3 ? 'Consistent' : !streak ? 'Review' : 'Building';
    const priority = streak >= 3 ? -1 : weight + (sessions ? 0 : 1);
    return { topic, count, sessions, setbacks, streak, status, priority };
  }).sort((a, b) => b.priority - a.priority);
}
