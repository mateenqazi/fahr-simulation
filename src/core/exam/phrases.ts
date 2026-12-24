import type { Turn } from '../town';
import type { Text } from './types';

/** Everything the examiner can say. */
export const PHRASES: Record<Turn | 'start' | 'stop' | 'free', Text> = {
  start: { de: 'Guten Tag. Bitte fahren Sie los.', en: 'Hello. Please move off.' },
  free: { de: 'Freie Fahrt. Fahren Sie, wohin Sie möchten.', en: 'Free drive. Go where you like.' },
  straight: { de: 'Fahren Sie bitte geradeaus weiter.', en: 'Please go straight on.' },
  right: { de: 'Biegen Sie an der nächsten Möglichkeit rechts ab.', en: 'Take the next road on the right.' },
  left: { de: 'Biegen Sie an der nächsten Möglichkeit links ab.', en: 'Take the next road on the left.' },
  stop: { de: 'Bitte halten Sie am rechten Fahrbahnrand an.', en: 'Please pull over on the right and stop.' },
};
