import type { Topic } from '../core/learning/topics';
import type { Scene } from './scenes';

interface Words { en: string; de: string }
export interface Question {
  id: string;
  scene: Scene;
  /** What one sees, in words */
  seen: Words;
  ask: Words;
  /** The first one is right; they are mixed before they are shown. */
  answers: readonly [Words, Words, Words];
  why: Words;
  /** Section of the German road traffic rules (StVO) */
  law: string;
  /** What to practise in the simulator; missing when the map has nothing for it */
  practise?: Topic;
}

/**
 * Our own examples for learning. They are not from the official catalogue of questions. The rules were compared on 29 December 2026
 * with a published copy of the StVO (dejure.org). The official page did not answer, and the StVO was changed on 21 December 2026, so the
 * sections have to be read again there: https://www.gesetze-im-internet.de/stvo_2013/
 */
export const QUESTIONS: readonly Question[] = [
  {
    id: 'right-first', scene: { road: 'junction', cars: ['right'], go: 'straight' }, law: '§ 8 Abs. 1', practise: 'rightFirst',
    seen: { en: 'A crossing without signs or lights. A red car comes from the right. You go straight on.', de: 'Eine Kreuzung ohne Schilder und Ampeln. Von rechts kommt ein rotes Auto. Du fährst geradeaus.' },
    ask: { en: 'Who drives first?', de: 'Wer fährt zuerst?' },
    answers: [{ en: 'The red car', de: 'Das rote Auto' }, { en: 'I do, because I go straight on', de: 'Ich, weil ich geradeaus fahre' }, { en: 'Whoever arrives first', de: 'Wer zuerst da ist' }],
    why: { en: 'Without signs or lights, the car from the right goes first. Going straight on or arriving first changes nothing.', de: 'Ohne Schilder und Ampeln gilt rechts vor links. Geradeausfahren oder früher ankommen ändert daran nichts.' },
  },
  {
    id: 'left-waits', scene: { road: 'junction', cars: ['left'], go: 'straight' }, law: '§ 8 Abs. 1, § 1', practise: 'rightFirst',
    seen: { en: 'A crossing without signs or lights. A red car comes from the left. You go straight on.', de: 'Eine Kreuzung ohne Schilder und Ampeln. Von links kommt ein rotes Auto. Du fährst geradeaus.' },
    ask: { en: 'What do you do?', de: 'Was machst du?' },
    answers: [{ en: 'I may go first, but I look and stay ready to brake', de: 'Ich darf zuerst fahren, schaue aber und bleibe bremsbereit' }, { en: 'I stop and wave the red car through', de: 'Ich halte an und winke das rote Auto durch' }, { en: 'I speed up to be quickly through', de: 'Ich gebe Gas, damit ich schnell durch bin' }],
    why: { en: 'You come from the right as seen by the red car. Still make sure that it really waits.', de: 'Aus Sicht des roten Autos kommst du von rechts. Vergewissere dich trotzdem, dass es wirklich wartet.' },
  },
  {
    id: 'stop', scene: { road: 'junction', sign: 'stop', go: 'right' }, law: '§ 41, Anlage 2, Zeichen 206', practise: 'stop',
    seen: { en: 'A crossing with a stop sign for you. Nobody else is there.', de: 'Eine Kreuzung mit Stoppschild für dich. Sonst ist niemand da.' },
    ask: { en: 'The road is empty. What do you do?', de: 'Die Straße ist leer. Was machst du?' },
    answers: [{ en: 'I stop completely at the line, look, and then drive', de: 'Ich halte an der Linie ganz an, schaue und fahre dann' }, { en: 'I roll slowly over the line', de: 'Ich rolle langsam über die Linie' }, { en: 'I slow down to walking speed, look to both sides and drive on', de: 'Ich fahre Schritt, schaue nach beiden Seiten und fahre dann weiter' }],
    why: { en: 'A stop sign always means: the wheels stand still. In the test, rolling over the line is a serious fault.', de: 'Am Stoppschild müssen die Räder immer stehen. Rollen über die Linie ist in der Prüfung ein schwerer Fehler.' },
  },
  {
    id: 'rain-speed', scene: { road: 'street', sign: '50' }, law: '§ 3 Abs. 1', practise: 'zone30',
    seen: { en: 'A street in the town with a limit of 50 km/h. It rains hard, and you cannot see far.', de: 'Eine Straße in der Stadt mit Tempo 50. Es regnet stark und du siehst nicht weit.' },
    ask: { en: 'How fast do you drive?', de: 'Wie schnell fährst du?' },
    answers: [{ en: 'Slower than 50, so that I can stop within what I see', de: 'Langsamer als 50, sodass ich innerhalb der Sichtweite anhalten kann' }, { en: 'Exactly 50, because that is allowed', de: 'Genau 50, weil es erlaubt ist' }, { en: 'As fast as the car behind me wants', de: 'So schnell, wie das Auto hinter mir möchte' }],
    why: { en: 'The number on the sign is the most in good conditions. Road, traffic, sight and weather decide how fast is right.', de: 'Die Zahl auf dem Schild gilt höchstens und bei guten Bedingungen. Straße, Verkehr, Sicht und Wetter bestimmen das richtige Tempo.' },
  },
  {
    id: 'left-oncoming', scene: { road: 'junction', cars: ['top'], go: 'left' }, law: '§ 9 Abs. 3', practise: 'left',
    seen: { en: 'You turn left. A red car comes towards you and goes straight on.', de: 'Du biegst links ab. Ein rotes Auto kommt dir entgegen und fährt geradeaus.' },
    ask: { en: 'What do you do?', de: 'Was machst du?' },
    answers: [{ en: 'I let the red car pass first', de: 'Ich lasse das rote Auto zuerst durch' }, { en: 'I turn quickly in front of it', de: 'Ich biege schnell davor ab' }, { en: 'I turn, because I have signalled', de: 'Ich biege ab, weil ich geblinkt habe' }],
    why: { en: 'Whoever turns left lets oncoming vehicles pass. A signal shows what you want, but it gives no priority.', de: 'Wer links abbiegt, lässt den Gegenverkehr durch. Blinken zeigt nur, was du vorhast. Vorrang gibt es dir nicht.' },
  },
  {
    id: 'right-walkers', scene: { road: 'junction', go: 'right', extra: 'walkers' }, law: '§ 9 Abs. 3', practise: 'right',
    seen: { en: 'You turn right. Two people cross the street into which you turn. There are no stripes.', de: 'Du biegst rechts ab. Zwei Personen überqueren die Straße, in die du abbiegst. Es gibt keinen Zebrastreifen.' },
    ask: { en: 'Who goes first?', de: 'Wer hat Vorrang?' },
    answers: [{ en: 'The people. I wait', de: 'Die Fußgänger. Ich warte' }, { en: 'I do, because there are no stripes', de: 'Ich, weil es keinen Zebrastreifen gibt' }, { en: 'I do, if I use the horn', de: 'Ich, wenn ich hupe' }],
    why: { en: 'Whoever turns pays special attention to people on foot and waits if necessary, also without a crossing.', de: 'Beim Abbiegen musst du auf Fußgänger besonders Rücksicht nehmen und wenn nötig warten, auch ohne Überweg.' },
  },
  {
    id: 'right-cyclist', scene: { road: 'junction', go: 'right', extra: 'cyclist' }, law: '§ 9 Abs. 3', practise: 'cyclist',
    seen: { en: 'You turn right. A cyclist rides beside you and goes straight on.', de: 'Du biegst rechts ab. Neben dir fährt jemand mit dem Rad geradeaus.' },
    ask: { en: 'What do you do?', de: 'Was machst du?' },
    answers: [{ en: 'I look over my right shoulder and let the cyclist pass', de: 'Ich mache den Schulterblick rechts und lasse das Rad durch' }, { en: 'I turn at once, because my car is faster than the cyclist', de: 'Ich biege sofort vor dem Rad ab, weil mein Auto schneller ist' }, { en: 'I look into the inside mirror only', de: 'Ich schaue nur in den Innenspiegel' }],
    why: { en: 'Cyclists who go straight on beside you go first. The mirror alone does not show them: look over your shoulder.', de: 'Radfahrer, die neben dir geradeaus fahren, haben Vorrang. Der Spiegel allein zeigt sie nicht: Schulterblick!' },
  },
  {
    id: 'pass-cyclist', scene: { road: 'street', extra: 'cyclist' }, law: '§ 5 Abs. 4', practise: 'cyclist',
    seen: { en: 'A street in the town. A cyclist rides in front of you.', de: 'Eine Straße in der Stadt. Vor dir fährt jemand mit dem Rad.' },
    ask: { en: 'How much room do you leave at the side when you overtake?', de: 'Wie viel Abstand hältst du beim Überholen zur Seite?' },
    answers: [{ en: 'At least 1.5 metres, outside of towns at least 2 metres', de: 'Mindestens 1,5 Meter, außerorts mindestens 2 Meter' }, { en: 'Half a metre is enough', de: 'Ein halber Meter reicht' }, { en: 'One metre everywhere', de: 'Überall einen Meter' }],
    why: { en: 'Without that much room, stay behind until there is enough.', de: 'Ist so viel Platz nicht da, bleibst du dahinter, bis es reicht.' },
  },
  {
    id: 'zebra', scene: { road: 'street', extra: 'zebra' }, law: '§ 26 Abs. 1', practise: 'zebra',
    seen: { en: 'A zebra crossing. Somebody stands at the kerb and wants to cross.', de: 'Ein Zebrastreifen. Jemand steht am Rand und möchte hinüber.' },
    ask: { en: 'What do you do?', de: 'Was machst du?' },
    answers: [{ en: 'I slow down early and let the person cross', de: 'Ich bremse früh und lasse die Person hinüber' }, { en: 'I drive on, because the person still stands on the pavement', de: 'Ich fahre weiter, weil die Person noch auf dem Gehweg steht' }, { en: 'I stop on the stripes', de: 'Ich halte auf dem Zebrastreifen an' }],
    why: { en: 'It is enough that somebody clearly wants to cross. Come slowly and wait before the stripes.', de: 'Es reicht, dass jemand erkennbar hinüber möchte. Fahre langsam heran und warte vor dem Zebrastreifen.' },
  },
  {
    id: 'tram', scene: { road: 'street', extra: 'tram' }, law: '§ 20 Abs. 2', practise: 'tram',
    seen: { en: 'A tram stands in the middle of the street. People get on and off across your lane.', de: 'Eine Straßenbahn steht in der Straßenmitte. Menschen steigen über deinen Fahrstreifen ein und aus.' },
    ask: { en: 'May you pass on the right?', de: 'Darfst du rechts vorbeifahren?' },
    answers: [{ en: 'Only at walking speed and with enough room; if needed, I wait', de: 'Nur mit Schrittgeschwindigkeit und genug Abstand; wenn nötig, warte ich' }, { en: 'Yes, at the usual speed', de: 'Ja, mit normalem Tempo' }, { en: 'Yes, if I use the horn', de: 'Ja, wenn ich hupe' }],
    why: { en: 'Nobody who gets on or off may be in danger or in the way of a car. When people walk across your lane, wait.', de: 'Fahrgäste dürfen weder gefährdet noch behindert werden. Gehen sie über deinen Fahrstreifen, dann warte.' },
  },
  {
    id: 'bus', scene: { road: 'street', extra: 'bus' }, law: '§ 20 Abs. 3 und 4',
    seen: { en: 'A bus in front of you drives towards its stop with hazard lights on.', de: 'Vor dir fährt ein Bus mit Warnblinklicht an seine Haltestelle heran.' },
    ask: { en: 'May you overtake it?', de: 'Darfst du ihn überholen?' },
    answers: [{ en: 'No. When it stands, I may pass at walking speed', de: 'Nein. Wenn er steht, darf ich mit Schrittgeschwindigkeit vorbei' }, { en: 'Yes, as long as it has not stopped and nobody gets off', de: 'Ja, solange er noch nicht steht und niemand aussteigt' }, { en: 'Yes, at 30 km/h', de: 'Ja, mit 30 km/h' }],
    why: { en: 'While it approaches the stop with hazard lights, overtaking is not allowed. Once it stands, walking speed also counts for oncoming traffic on the same road.', de: 'Solange er sich mit Warnblinklicht nähert, ist Überholen verboten. Steht er, gilt Schrittgeschwindigkeit auch für den Gegenverkehr auf derselben Fahrbahn.' },
  },
  {
    id: 'arrows', scene: { road: 'lanes' }, law: '§ 41, Anlage 2, Zeichen 297', practise: 'lanes',
    seen: { en: 'Three lanes with arrows before a junction. Your lane only goes straight on, but you want to turn right.', de: 'Drei Fahrstreifen mit Pfeilen vor einer Kreuzung. Deiner führt nur geradeaus, du möchtest aber rechts abbiegen.' },
    ask: { en: 'You notice it at the line. What do you do?', de: 'Du merkst es erst an der Linie. Was machst du?' },
    answers: [{ en: 'I follow the arrow and find another way', de: 'Ich folge dem Pfeil und suche einen anderen Weg' }, { en: 'I signal and turn right all the same, if nobody is there', de: 'Ich blinke und biege trotzdem rechts ab, wenn niemand da ist' }, { en: 'I stop and drive back', de: 'Ich halte an und fahre zurück' }],
    why: { en: 'Between lane lines, the arrows are an order. A wrong way costs a minute, but it is not a fault.', de: 'Zwischen Fahrstreifenlinien sind Pfeile Vorschrift. Ein falscher Weg kostet eine Minute, ist aber kein Fehler.' },
  },
  {
    id: 'lane-change', scene: { road: 'lanes', cars: ['left'] }, law: '§ 7 Abs. 5', practise: 'lanes',
    seen: { en: 'You want to move to the left lane. A red car drives there, a little behind you.', de: 'Du möchtest auf den linken Fahrstreifen. Dort fährt ein rotes Auto, ein wenig hinter dir.' },
    ask: { en: 'What do you do?', de: 'Was machst du?' },
    answers: [{ en: 'I wait until there is a gap, and I signal in good time', de: 'Ich warte auf eine Lücke und blinke rechtzeitig' }, { en: 'I signal and move over; the red car has to brake', de: 'Ich blinke und wechsle; das rote Auto muss bremsen' }, { en: 'I move over slowly without a signal', de: 'Ich wechsle langsam ohne Blinken' }],
    why: { en: 'You may only change the lane when nobody is in danger. The signal alone gives you no right to it.', de: 'Den Fahrstreifen darfst du nur wechseln, wenn niemand gefährdet wird. Blinken allein gibt dir kein Recht darauf.' },
  },
  {
    id: 'ring', scene: { road: 'ring', cars: ['left'], sign: 'ring' }, law: '§ 8 Abs. 1a', practise: 'roundabout',
    seen: { en: 'A roundabout with its signs. A red car is already in it.', de: 'Ein Kreisverkehr mit Schildern. Ein rotes Auto ist schon darin.' },
    ask: { en: 'What is right when you drive in?', de: 'Was ist beim Einfahren richtig?' },
    answers: [{ en: 'I let the red car pass and do not signal', de: 'Ich lasse das rote Auto durch und blinke nicht' }, { en: 'I signal right and go first', de: 'Ich blinke rechts und fahre zuerst' }, { en: 'I signal left, because I drive around', de: 'Ich blinke links, weil ich herumfahre' }],
    why: { en: 'Whoever is in the ring goes first. Do not signal on the way in; signal right before you leave.', de: 'Wer im Kreis ist, hat Vorfahrt. Beim Einfahren wird nicht geblinkt, vor dem Ausfahren rechts.' },
  },
  {
    id: 'merge', scene: { road: 'merge', cars: ['left'] }, law: '§ 18 Abs. 3',
    seen: { en: 'You are on the entry lane of a motorway. A red car drives in the right lane beside you.', de: 'Du bist auf dem Einfädelungsstreifen einer Autobahn. Auf dem rechten Fahrstreifen fährt neben dir ein rotes Auto.' },
    ask: { en: 'Who goes first?', de: 'Wer hat Vorfahrt?' },
    answers: [{ en: 'The red car. I use the lane to speed up and find a gap', de: 'Das rote Auto. Ich beschleunige auf dem Streifen und suche eine Lücke' }, { en: 'I do. The cars on the motorway have to make room for me', de: 'Ich. Die Autos auf der Autobahn müssen mir Platz machen, damit ich hineinkomme' }, { en: 'Both, one after the other', de: 'Beide abwechselnd' }],
    why: { en: 'Traffic on the motorway goes first. Speed up, check mirror and shoulder, and use a gap. The simulator has no motorway to practise this.', de: 'Der Verkehr auf der Autobahn hat Vorfahrt. Beschleunige, prüfe Spiegel und Schulterblick und nutze eine Lücke. Im Simulator gibt es dafür keine Autobahn.' },
  },
  {
    id: 'corridor', scene: { road: 'lanes', extra: 'queue' }, law: '§ 11 Abs. 2',
    seen: { en: 'A motorway with three lanes. All cars drive at walking speed or stand.', de: 'Eine Autobahn mit drei Fahrstreifen. Alle fahren Schritt oder stehen.' },
    ask: { en: 'Where do you leave a way for ambulances?', de: 'Wo bildest du die Rettungsgasse?' },
    answers: [{ en: 'Between the left lane and the one directly right of it', de: 'Zwischen dem linken Fahrstreifen und dem direkt rechts daneben' }, { en: 'On the hard shoulder', de: 'Auf dem Standstreifen' }, { en: 'Between the middle lane and the right one', de: 'Zwischen dem mittleren und dem rechten Fahrstreifen' }],
    why: { en: 'Do it as soon as the traffic only moves at walking speed, not when you hear the siren.', de: 'Bilde sie, sobald der Verkehr nur noch Schritt fährt, und nicht erst, wenn du das Martinshorn hörst.' },
  },
  {
    id: 'distance', scene: { road: 'street', cars: ['top'] }, law: '§ 4 Abs. 1',
    seen: { en: 'You follow a red car in the town.', de: 'Du fährst in der Stadt hinter einem roten Auto.' },
    ask: { en: 'How much distance do you keep?', de: 'Wie viel Abstand hältst du?' },
    answers: [{ en: 'So much that I can stop, even if it brakes suddenly', de: 'So viel, dass ich anhalten kann, auch wenn es plötzlich bremst' }, { en: 'One car length is always enough', de: 'Eine Wagenlänge reicht immer' }, { en: 'As little as possible, so that nobody cuts in', de: 'So wenig wie möglich, damit sich niemand dazwischendrängt' }],
    why: { en: 'The faster you are and the wetter the road, the more room you need.', de: 'Je schneller du bist und je nasser die Straße ist, desto mehr Abstand brauchst du.' },
  },
];

export const LAW_URL = 'https://www.gesetze-im-internet.de/stvo_2013/';
