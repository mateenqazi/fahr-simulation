import type { ReportFault } from '../faults';
import type { Driver, Side } from '../types';

type Glance = 'left' | 'right' | 'mirror';
type Verdict = 'ok' | 'early' | 'late' | 'missing';

/** Seconds before the turn begins in which a look counts. The mirror comes first, then the signal, then the shoulder. */
const VALID = { shoulder: 6, mirror: 10 };
/** Advice comes again these seconds earlier, because the turn itself is still a few metres away. */
const SPARE = { shoulder: 2, mirror: 4 };

/** Remembers where the driver looked on the way to a junction and judges it when the car has turned. */
export class Observation {
  /** The last look before the car began to turn */
  private before = new Map<Glance, number>();
  /** Looks that came only after that */
  private after = new Set<Glance>();
  private turnedAt: number | null = null;
  /** On a wide junction, some seconds go by between its edge and the turn. */
  private enteredAt: number | null = null;

  constructor(private report: ReportFault) {}

  /** `turning` says whether the car has begun to turn. */
  watch(time: number, driver: Driver, turning: boolean, inJunction = false) {
    if (inJunction) this.enteredAt ??= time;
    if (turning) this.turnedAt ??= time;
    const seen: Glance[] = [];
    if (driver.look) seen.push(driver.look < 0 ? 'left' : 'right');
    if (driver.mirror) seen.push('mirror');
    for (const glance of seen) {
      if (this.turnedAt === null) this.before.set(glance, time);
      else this.after.add(glance);
    }
  }

  /** Reports what was wrong with the looks for a turn to this side. */
  judge(time: number, side: Exclude<Side, 0>) {
    const mirror = this.verdict('mirror', time, VALID.mirror);
    if (mirror === 'missing') this.report('mirror', 0, { measurements: { windowSeconds: VALID.mirror } });
    if (mirror === 'early') this.report('mirrorEarly', 0, { looked: this.before.get('mirror'), measurements: { windowSeconds: VALID.mirror } });
    if (mirror === 'late') this.report('mirrorLate', 0, { measurements: { windowSeconds: VALID.mirror } });

    const [right, wrong]: Glance[] = side < 0 ? ['left', 'right'] : ['right', 'left'];
    const shoulder = this.verdict(right, time, VALID.shoulder);
    if (shoulder === 'ok') return;
    if (this.verdict(wrong, time, VALID.shoulder) === 'ok') this.report('shoulderWrong', 0, { side, measurements: { windowSeconds: VALID.shoulder } });
    else if (shoulder === 'late') this.report('shoulderLate', 0, { side, measurements: { windowSeconds: VALID.shoulder } });
    else if (shoulder === 'early') this.report('shoulderEarly', 0, { side, measurements: { windowSeconds: VALID.shoulder }, looked: this.before.get(right) });
    else this.report('shoulder', 0, { side, measurements: { windowSeconds: VALID.shoulder } });
  }

  /** Would the looks so far be right for a turn that begins in a moment? */
  isReady(time: number, side: Exclude<Side, 0>) {
    return {
      mirror: this.verdict('mirror', time, VALID.mirror - SPARE.mirror) === 'ok',
      shoulder: this.verdict(side < 0 ? 'left' : 'right', time, VALID.shoulder - SPARE.shoulder) === 'ok',
    };
  }

  /** Begins anew: a look belongs to the next junction only. */
  reset() {
    this.before.clear();
    this.after.clear();
    this.turnedAt = this.enteredAt = null;
  }

  private verdict(glance: Glance, time: number, valid: number): Verdict {
    const looked = this.before.get(glance);
    if (looked !== undefined && (this.enteredAt ?? this.turnedAt ?? time) - looked <= valid) return 'ok';
    if (this.after.has(glance)) return 'late';
    return looked === undefined ? 'missing' : 'early';
  }
}
