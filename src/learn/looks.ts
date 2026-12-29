/** The order of looks and signals, for practice without a car */
export const STEPS = {
  mirror: { en: 'Mirrors', de: 'Spiegel' },
  left: { en: 'Signal left', de: 'Links blinken' },
  right: { en: 'Signal right', de: 'Rechts blinken' },
  overLeft: { en: 'Look over the left shoulder', de: 'Schulterblick links' },
  overRight: { en: 'Look over the right shoulder', de: 'Schulterblick rechts' },
} as const;
export type Step = keyof typeof STEPS;

export interface Manoeuvre { id: string; en: string; de: string; steps: readonly Step[] }
/** The simulator asks for the same order. */
export const MANOEUVRES: readonly Manoeuvre[] = [
  { id: 'right', en: 'You want to turn right.', de: 'Du möchtest rechts abbiegen.', steps: ['mirror', 'right', 'overRight'] },
  { id: 'left', en: 'You want to turn left.', de: 'Du möchtest links abbiegen.', steps: ['mirror', 'left', 'overLeft'] },
  { id: 'lane', en: 'You want to move to the left lane.', de: 'Du möchtest auf den linken Fahrstreifen wechseln.', steps: ['mirror', 'left', 'overLeft'] },
  { id: 'away', en: 'You stand at the right kerb and want to move off.', de: 'Du stehst am rechten Rand und möchtest losfahren.', steps: ['mirror', 'left', 'overLeft'] },
  { id: 'ring', en: 'You want to leave a roundabout.', de: 'Du möchtest einen Kreisverkehr verlassen.', steps: ['mirror', 'right', 'overRight'] },
];

export type Reply = 'good' | 'done' | 'early' | 'wrongSide' | 'missing';
/** Judges the next step; a wrong one does not count, and one simply tries again. */
export function nextStep(steps: readonly Step[], done: number, chosen: Step): Reply {
  if (steps[done] === chosen) return done === steps.length - 1 ? 'done' : 'good';
  if (steps.indexOf(chosen) > done) return 'early';
  return steps.includes(chosen) ? 'missing' : 'wrongSide';
}
export const REPLIES: Record<Reply, { en: string; de: string }> = {
  good: { en: 'Right. What comes next?', de: 'Richtig. Was kommt als Nächstes?' },
  done: { en: 'Right, that is the whole order. Now turn, slowly.', de: 'Richtig, das ist die ganze Reihenfolge. Jetzt langsam fahren.' },
  early: { en: 'That comes later. First, something else is needed.', de: 'Das kommt später. Vorher fehlt noch etwas.' },
  wrongSide: { en: 'That is the wrong side.', de: 'Das ist die falsche Seite.' },
  missing: { en: 'You have done that already.', de: 'Das hast du schon gemacht.' },
};
