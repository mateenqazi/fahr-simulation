/**
 * What could be counted if somebody allows it, and nothing else. There is no endpoint: the counts stay in this browser until the owner
 * of the page approves one (see docs/PRIVACY.md). Nothing here can hold a place, a route, a name, a time of day or a picture.
 */
export const EVENT_VERSION = 1;
/** With another text or another list of fields, everybody is asked again. */
export const CONSENT_VERSION = 1;

/** Rough steps of time in seconds: enough to see a slow start, too rough to recognise a person */
const STEPS = [2, 5, 12, 30, 120, 600, 1800] as const;
export const roughly = (seconds: number) => {
  const step = STEPS.find((s) => seconds < s);
  return step ? `<${step}s` : `>=${STEPS[STEPS.length - 1]}s`;
};

/** For each event, the values that its detail may have. Anything else is thrown away. */
export const EVENTS = {
  landingOpened: [], startClicked: ['menu', 'first', 'topic'], loadingFinished: 'duration', loadingFailed: ['offline', 'graphics', 'code'],
  firstDriveDone: [], examStarted: ['exam', 'practice'], examEnded: ['passed', 'failed', 'cancelled'], trainingRepeated: [],
  qualityReduced: [], pictureLost: [], leftEarly: 'duration',
} as const satisfies Record<string, 'duration' | readonly string[]>;
export type EventName = keyof typeof EVENTS;

/** The name under which an event is counted; null when it must not be counted */
export function keyOf(name: string, detail?: string): string | null {
  if (!Object.hasOwn(EVENTS, name)) return null;
  const allowed: 'duration' | readonly string[] = EVENTS[name as EventName];
  if (allowed === 'duration') return detail && (STEPS.some((s) => detail === `<${s}s`) || detail === `>=${STEPS[STEPS.length - 1]}s`) ? `${name}:${detail}` : null;
  if (!allowed.length) return detail === undefined ? name : null;
  return detail !== undefined && allowed.includes(detail) ? `${name}:${detail}` : null;
}
