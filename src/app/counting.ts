import { CONSENT_VERSION, EVENT_VERSION, keyOf, type EventName } from '../core/events';

const KEYS = { consent: 'fahrsimulation-counting', counts: 'fahrsimulation-counts' };
export interface Counts { version: number; events: Record<string, number> }

function read(key: string): unknown {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null');
  } catch {
    return null;
  }
}
function write(key: string, value: unknown) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch { /* Then nothing is counted. */ }
}

/** Only a yes to the present text counts. No answer, a no and an old yes are all a no. */
export const isCounting = () => {
  const found = read(KEYS.consent) as { version?: unknown; yes?: unknown } | null;
  return found?.yes === true && found.version === CONSENT_VERSION;
};
/** A no also deletes what was counted before. */
export function setCounting(yes: boolean) {
  write(KEYS.consent, { version: CONSENT_VERSION, yes });
  if (!yes) write(KEYS.counts, null);
}

export function readCounts(): Counts {
  const found = read(KEYS.counts) as Partial<Counts> | null;
  if (found?.version !== EVENT_VERSION || !found.events || typeof found.events !== 'object') return { version: EVENT_VERSION, events: {} };
  return { version: EVENT_VERSION, events: Object.fromEntries(Object.entries(found.events).filter(([key, n]) => keyOf(...(key.split(':') as [string, string?])) === key && Number.isInteger(n))) };
}

/** Adds one to a sum in this browser. There is no way out for it: no request, no list of single events, no identifier. */
export function countEvent(name: EventName, detail?: string) {
  if (!isCounting()) return;
  const key = keyOf(name, detail);
  if (!key) return;
  const counts = readCounts();
  counts.events[key] = (counts.events[key] ?? 0) + 1;
  write(KEYS.counts, counts);
}
