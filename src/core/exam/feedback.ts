import { speedKmh } from '../car/speed';
import type { FaultId } from './faults';
import type { Decision } from './decision';
import type { ContactReview } from './contactReview';

type Lang = 'de' | 'en';

// Background reading only. Simulator thresholds and grades are never attributed to the StVO.
const sections: Partial<Record<FaultId, number>> = {
  speed: 3, speedHigh: 3, distance: 4, cyclistGap: 5,
  laneCut: 7, laneShoulder: 7, laneSignal: 7, laneMirror: 7,
  giveWay: 8, turnPerson: 9, shoulder: 9, shoulderWrong: 9, shoulderLate: 9, shoulderEarly: 9,
  mirror: 9, mirrorEarly: 9, mirrorLate: 9, signal: 9, signalWrong: 9,
  busOvertake: 20, busLeave: 20, stopPass: 20, busPass: 20, passengerDanger: 20,
  zebra: 26, red: 37, yellow: 37, emergencyBlocked: 38,
};

export function ruleSource(id: FaultId) {
  const section = sections[id];
  return typeof section === 'number' ? { label: `StVO § ${section}`, url: `https://www.gesetze-im-internet.de/stvo_2013/__${section}.html` } : null;
}

/** The same evidence for the live view and the printable report. No inference of actual braking from a projection. */
export function decisionLines(d: Decision, language: Lang): string[] {
  const de = language === 'de';
  const n = (value: number) => value.toLocaleString(language, { maximumFractionDigits: 2 });
  const m = d.measurements;
  const lines = [
    `${de ? 'Simulationsregel' : 'Simulator rule'} ${d.policy} · ${d.rule} · ${n(d.occurred)} s`,
    `${n(speedKmh(d.speed))} km/h · ${de ? 'Tempolimit' : 'Limit'} ${n(d.limit)} km/h`,
  ];
  const add = (en: string, german: string, value: number | undefined, unit: string) => {
    if (value !== undefined && Number.isFinite(value)) lines.push(`${de ? german : en} ${n(value)} ${unit}`.trim());
  };
  if (d.detected - d.occurred > .01) add('Detected at', 'Erkannt bei', d.detected, 's');
  if (d.prior) add('Previous occurrences', 'Bisherige Fälle', d.prior, '');
  if (d.driver) {
    const signal = d.driver.signal;
    lines.push(de ? 'Blinker ' + (signal < 0 ? 'links' : signal > 0 ? 'rechts' : 'aus')
      : 'Indicator ' + (signal < 0 ? 'left' : signal > 0 ? 'right' : 'off'));
    if (d.driver.unproven) lines.push(de ? 'Blick nicht sicher erfasst' : 'Look not reliably observed');
  }
  if (m.light) lines.push(de ? (m.light === 'red' ? 'Ampel rot' : 'Ampel gelb') : 'Signal ' + m.light);
  if (m.stopped === false) lines.push(de ? 'Kein Halt an der Linie' : 'No stop at the line');
  if (m.side) lines.push(m.side < 0 ? (de ? 'Manöver links' : 'Left manoeuvre') : (de ? 'Manöver rechts' : 'Right manoeuvre'));
  add('Duration', 'Dauer', m.duration, 's');
  add('Speed threshold', 'Geschwindigkeitsschwelle', m.thresholdKmh, 'km/h');
  add('Time threshold', 'Zeitschwelle', m.thresholdSeconds, 's');
  add('Look window', 'Blickzeitfenster', m.windowSeconds, 's');
  add('Last look at', 'Letzter Blick bei', d.looked, 's');
  add('Smallest gap', 'Kleinster Abstand', d.gap?.metres, 'm');
  add('Time gap', 'Zeitabstand', d.gap?.seconds, 's');
  if (m.cutIn) lines.push(de ? 'Kurzer Abstand beim ersten Erfassen' : 'Short gap when first detected');
  add('Grace period', 'Reaktionsfrist', m.graceSeconds, 's');
  add('Minimum separation', 'Mindestabstand', m.minimumMetres, 'm');
  add('Estimated time to junction', 'Geschätzte Zeit zur Kreuzung', m.arrivalSeconds, 's');
  add('Available distance', 'Verfügbarer Weg', m.availableMetres, 'm');
  add('Stopping threshold', 'Anhalteschwelle', m.stoppingMetres, 'm');
  add('Longitudinal offset', 'Längsversatz', m.longitudinalMetres, 'm');
  add('Lateral separation', 'Seitenabstand', m.lateralMetres, 'm');
  if (d.contact) {
    add('Earlier gap', 'Vorheriger Abstand', d.contact.previousGap, 'm');
    add('Time before impact', 'Zeit vor dem Aufprall', d.contact.reactionWindow, 's');
  }
  if (d.other) {
    add('Offset to the right', 'Versatz nach rechts', d.other.right, 'm');
    add('Offset ahead', 'Versatz nach vorn', d.other.ahead, 'm');
    add('Other vehicle', 'Anderes Fahrzeug', speedKmh(d.other.speed), 'km/h');
    add('Closing speed', 'Annäherung', d.other.closing, 'm/s');
    lines.push(de ? `Bei konstanter Fahrt: geringster Abstand der Mittelpunkte ${n(d.other.nearest)} m nach ${n(d.other.seconds)} s (3 s Vorschau).`
      : `At constant velocity, closest centre distance ${n(d.other.nearest)} m after ${n(d.other.seconds)} s (3 s projection).`);
  }
  return lines;
}

export function reviewLine(review: ContactReview, language: Lang) {
  const de = language === 'de';
  const event = review.cause === 'lateCutIn' ? (de ? 'Spätes Einscheren' : 'Late cut-in')
    : (de ? 'Von hinten getroffen' : 'Struck from behind');
  return `${Math.round(review.time)} s · ${event} · ${de ? 'kein Fehler gewertet' : 'no penalty'}`;
}
