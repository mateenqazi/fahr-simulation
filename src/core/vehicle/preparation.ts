import type { FaultId } from '../exam/faults';
import type { Text } from '../exam/types';

export type MirrorName = 'left' | 'inside' | 'right';
/** Turned to the side and up, from -1 to 1. 0 is right for this driver. */
export interface MirrorAngle {
  yaw: number;
  pitch: number;
}

/** What still has to be done before the drive */
export type SetupStep = 'seat' | 'mirrors' | 'belt';

/** So far from the best position, everything is still good. */
const GOOD = { seat: 0.22, mirror: 0.2 };

export interface Question extends Text {
  answers: (Text & { right?: boolean })[];
}

/** Questions about the safety of the car, as examiners ask them before the drive */
export const QUESTIONS: readonly Question[] = [
  { de: 'Wie tief muss das Profil der Reifen mindestens sein?', en: 'What is the least tread depth of the tyres that the law allows?', answers: [{ de: '1,6 mm', en: '1.6 mm', right: true }, { de: '0,8 mm', en: '0.8 mm' }, { de: '3,5 mm', en: '3.5 mm' }] },
  { de: 'Die rote Öldrucklampe leuchtet während der Fahrt. Was tun Sie?', en: 'The red oil pressure lamp lights up while you drive. What do you do?', answers: [{ de: 'Langsam weiterfahren', en: 'Drive on slowly' }, { de: 'Anhalten und den Motor abstellen', en: 'Stop and switch the engine off', right: true }, { de: 'Bei der nächsten Inspektion melden', en: 'Mention it at the next service' }] },
  { de: 'Wie prüfen Sie die Bremslichter, wenn Sie allein sind?', en: 'How do you check the brake lights when you are alone?', answers: [{ de: 'Mit der Spiegelung in einer Scheibe oder an einer Wand', en: 'With the reflection in a window or on a wall', right: true }, { de: 'Mit der Kontrollleuchte für das Fernlicht', en: 'With the lamp for the high beam' }, { de: 'Das ist nicht nötig', en: 'It is not necessary' }] },
  { de: 'Wann prüfen Sie den Reifendruck?', en: 'When do you check the tyre pressure?', answers: [{ de: 'Nach einer langen Fahrt', en: 'After a long drive' }, { de: 'Wenn die Reifen kalt sind', en: 'When the tyres are cold', right: true }, { de: 'Nur beim Reifenwechsel', en: 'Only when changing the tyres' }] },
  { de: 'Welches Licht brauchen Sie bei Regen am Tag?', en: 'Which light do you need in rain during the day?', answers: [{ de: 'Nur das Standlicht', en: 'Only the parking light' }, { de: 'Das Abblendlicht', en: 'The low beam', right: true }, { de: 'Das Fernlicht', en: 'The high beam' }] },
  { de: 'Wo finden Sie den richtigen Reifendruck?', en: 'Where do you find the right tyre pressure?', answers: [{ de: 'An der Tür, am Tankdeckel oder in der Betriebsanleitung', en: 'On the door, the fuel flap or in the manual', right: true }, { de: 'Auf dem Führerschein', en: 'On the driving licence' }, { de: 'Auf der Reifenflanke als Höchstgeschwindigkeit', en: 'On the side of the tyre as its highest speed' }] },
];

/** Seat, mirrors, belt and one question. Somebody else has driven the car before, so nothing fits. */
export class Preparation {
  /** -1 is far back, 1 is close to the wheel */
  seat: number;
  readonly mirrors: Record<MirrorName, MirrorAngle>;
  belt = false;
  readonly question: Question;
  /** The number of the chosen answer */
  answer: number | null = null;

  constructor(random: () => number = Math.random) {
    const away = () => (random() < 0.5 ? -1 : 1) * (0.5 + random() * 0.5);
    this.seat = away();
    const angle = (): MirrorAngle => ({ yaw: away(), pitch: away() });
    this.mirrors = { left: angle(), inside: angle(), right: angle() };
    this.question = QUESTIONS[Math.floor(random() * QUESTIONS.length)];
  }

  isMirrorSet(name: MirrorName) {
    const { yaw, pitch } = this.mirrors[name];
    return Math.abs(yaw) <= GOOD.mirror && Math.abs(pitch) <= GOOD.mirror;
  }

  get isSeatSet() {
    return Math.abs(this.seat) <= GOOD.seat;
  }

  get missing(): SetupStep[] {
    const mirrors = (['left', 'inside', 'right'] as const).every((m) => this.isMirrorSet(m));
    return [...(this.isSeatSet ? [] : ['seat' as const]), ...(mirrors ? [] : ['mirrors' as const]), ...(this.belt ? [] : ['belt' as const])];
  }

  get isAnsweredRight() {
    return this.answer !== null && !!this.question.answers[this.answer].right;
  }

  /** What the examiner writes down when the car moves off now */
  get faults(): FaultId[] {
    const id = { seat: 'seat', mirrors: 'mirrorsSet', belt: 'belt' } as const;
    return [...this.missing.map((m) => id[m]), ...(this.isAnsweredRight ? [] : ['vehicleCheck' as const])];
  }

  /** Does everything at once, for whoever wants to skip it in practice. */
  setAll() {
    this.seat = 0;
    this.belt = true;
    for (const m of Object.values(this.mirrors)) m.yaw = m.pitch = 0;
    this.answer = this.question.answers.findIndex((a) => a.right);
  }
}
