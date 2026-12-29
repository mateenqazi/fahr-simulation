import { nameAtEnd, nameAtStart, exitsOf, type Turn } from '../town';
import type { Plan } from './route';
import type { Text } from './types';

const ORDINALS = { de: ['erste', 'zweite', 'dritte', 'vierte', 'fünfte', 'sechste', 'siebte', 'achte'], en: ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth'] };

/** Which exit of a roundabout to take, beginning with 1 */
export const takeExit = (number: number): Text => ({
  de: `Nehmen Sie im Kreisverkehr die ${ORDINALS.de[number - 1]} Ausfahrt.`,
  en: `At the roundabout, take the ${ORDINALS.en[number - 1]} exit.`,
});

/** What the examiner says besides directions */
export const PHRASES = {
  furtherOn: { de: 'Hier geht es nicht. Bitte fahren Sie noch ein Stück weiter und halten Sie dicht am rechten Rand, mit Abstand zu Kreuzungen und Überwegen.', en: 'Not here, please. Drive a little further and stop close to the right kerb, clear of junctions and crossings.' },
  start: { de: 'Guten Tag. Bitte fahren Sie los, wenn Sie so weit sind.', en: 'Hello. Please move off when you are ready.' },
  training: { de: 'Wir beginnen mit der Übung. Bitte fahren Sie los.', en: 'Let us begin the exercise. Please move off.' },
  free: { de: 'Freie Fahrt. Fahren Sie, wohin Sie möchten.', en: 'Free drive. Go where you like.' },
  stop: { de: 'Bitte halten Sie bei nächster Gelegenheit am rechten Fahrbahnrand an.', en: 'Please pull over on the right at the next opportunity and stop.' },
  outside: { de: 'Wir fahren jetzt auf eine schnellere Straße. Achten Sie bitte auf die Geschwindigkeit.', en: 'We are now going to a faster road. Please watch your speed.' },
  goesOn: { de: 'Bitte fahren Sie auf dieser Straße weiter, bis ich Ihnen etwas anderes sage.', en: 'Please stay on this road until I tell you something else.' },
  recalculated: { de: 'Das macht nichts. Ich berechne den Weg neu.', en: 'Never mind. I am working out a new way.' },
  repeat: { de: 'Wir fahren diese Stelle noch einmal.', en: 'We will drive this place again.' },
  again: { de: 'Das hat noch nicht geklappt. Bitte versuchen Sie es noch einmal.', en: 'That did not work yet. Please try once more.' },
  taskDone: { de: 'Danke, das genügt. Fahren Sie bitte weiter.', en: 'Thank you, that is enough. Please drive on.' },
} satisfies Record<string, Text>;

const WAY: Record<Turn, Text> = {
  straight: { de: 'fahren Sie bitte geradeaus weiter', en: 'please go straight on' },
  right: { de: 'biegen Sie bitte rechts ab', en: 'please turn right' },
  left: { de: 'biegen Sie bitte links ab', en: 'please turn left' },
};
const SIDE = { right: { de: 'rechts', en: 'right' }, left: { de: 'links', en: 'left' } };

/** Where the next direction is, in the words of a German examiner */
function placeOf({ link, turn }: Plan): Text {
  const exits = exitsOf(link);
  if (link.arrival.control === 'light') return { de: 'An der Ampel', en: 'At the traffic lights' };
  if (link.arrival.control === 'stop') return { de: 'Am Stoppschild', en: 'At the stop sign' };
  // A road that ends here: one can only go to the left or to the right.
  if (turn !== 'straight' && link.to.arms.length === 3 && exits.length === 2 && exits.every((e) => Math.abs(Math.sin(e.path.pose(0).heading - link.arrival.heading)) > 0.7))
    return { de: 'Am Ende der Straße', en: 'At the end of the road' };
  if (turn !== 'straight' && link.to.arms.length === 3) return { de: 'An der nächsten Einmündung', en: 'At the next side road' };
  return { de: 'An der nächsten Kreuzung', en: 'At the next junction' };
}

/** The direction for a junction. With several lanes, the examiner asks early to choose the right one. */
export function directionText(plan: Plan): Text {
  const { link, exit, turn } = plan;
  if (exitsOf(link).length === 1) {
    const only = WAY[turn];
    return { de: `Folgen Sie bitte dem Straßenverlauf und ${only.de.replace(' bitte', '')}.`, en: `Please follow the road and ${only.en.replace('please ', '')}.` };
  }
  const place = placeOf(plan);
  if (link.lanes.length > 1 && turn !== 'straight') {
    const side = SIDE[turn];
    return { de: `Ordnen Sie sich bitte ${side.de} ein. ${place.de} ${WAY[turn].de}.`, en: `Please get into the ${side.en} lane. ${place.en}, ${WAY[turn].en}.` };
  }
  if (turn === 'straight' && link.arrival.control === 'priority' && nameAtStart(exit) && nameAtStart(exit) === nameAtEnd(link))
    return { de: 'Folgen Sie bitte weiter der Vorfahrtstraße.', en: 'Please keep to the priority road.' };
  return { de: `${place.de} ${WAY[turn].de}.`, en: `${place.en}, ${WAY[turn].en}.` };
}
