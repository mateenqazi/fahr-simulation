/** The opening shot has its own clock. Exam and replay time start after the handoff. */
export const ENTRY_DURATION = 7.3;

export function ease(time: number, from: number, to: number) {
  const x = Math.max(0, Math.min(1, (time - from) / (to - from)));
  return x * x * (3 - 2 * x);
}

export function entryAt(time: number) {
  const open = ease(time, 1.18, 2.24) - ease(time, 4.22, 4.97);
  const cabin = time >= 5.42;
  return {
    time, open, cabin,
    fade: ease(time, 5.22, 5.42) - ease(time, 5.42, 5.67),
    settle: ease(time, 5.42, ENTRY_DURATION),
    press: ease(time, 5.85, 5.98) - ease(time, 6.18, 6.32),
    power: ease(time, 5.92, 6.13),
    check: time >= 5.96 && time < 6.7,
    sweep: ease(time, 5.94, 6.33) - ease(time, 6.33, 6.95),
    running: time >= 6.22,
    finished: time >= ENTRY_DURATION,
  };
}

export type Entry = ReturnType<typeof entryAt>;
