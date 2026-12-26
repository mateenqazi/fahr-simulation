import { densityAt, type Density } from '../core/hazards';
import type { Settings } from './settings';

const TIMES: Record<Settings['daytime'], string> = { morning: 'morning', noon: 'noon', day: 'afternoon', evening: 'evening', night: 'night' };
const AMOUNTS: Record<Density, string> = {
  quiet: 'the streets are almost empty',
  light: 'only a few cars',
  normal: 'normal traffic',
  dense: 'a lot of traffic',
  rush: 'many cars at junctions',
};

/** Says in the menu what traffic to expect. */
export function trafficLine({ daytime, week, density }: Pick<Settings, 'daytime' | 'week' | 'density'>) {
  if (density !== 'auto') return `Chosen in the settings: ${AMOUNTS[density]}`;
  const expected = densityAt(daytime, week);
  const isFree = week === 'free';
  const when = expected === 'rush' ? (isFree ? 'Busiest time of the day' : 'Rush hour') : `${isFree ? 'Free day' : 'Workday'}, ${TIMES[daytime]}`;
  return `${when}: ${AMOUNTS[expected]}`;
}
