import { densityAt, type Density } from '../core/hazards';
import { inBerlin, windowFor } from '../core/transit/calendar';
import type { Timetable } from '../core/transit/timetable';
import { t } from '../i18n';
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
  if (density !== 'auto') return t('Chosen in the settings: {amount}', { amount: t(AMOUNTS[density]) });
  const expected = densityAt(daytime, week);
  const isFree = week === 'free';
  const when = expected === 'rush' ? (isFree ? t('Busiest time of the day') : t('Rush hour')) : `${t(isFree ? 'Free day' : 'Workday')}, ${t(TIMES[daytime])}`;
  return `${when}: ${t(AMOUNTS[expected])}`;
}

const dated = (day: number) => `${day % 100}.${Math.floor(day / 100) % 100}.${Math.floor(day / 10000)}`;

/** Says which hour of the timetable a drive takes, and that nothing of it is live. `now` is the real time. */
export function transitLine({ daytime, week, weather }: Pick<Settings, 'daytime' | 'week' | 'weather'>, timetable: Timetable | undefined, now: number, solarTime?: number) {
  if (!timetable?.lines.length) return 'Buses and trams: estimated, without a timetable';
  const window = windowFor({ daytime, week, weather, solarTime });
  const { from, to } = timetable.source;
  if (!timetable.isKnown(window)) return `Buses and trams: estimated, the timetable does not cover this kind of day (${window.label})`;
  const age = timetable.isOutside(inBerlin(now).day) ? `an earlier or later timetable (${dated(from)} to ${dated(to)})` : `the timetable from ${dated(from)} to ${dated(to)}`;
  return `Buses and trams: ${window.isAssumed ? 'assumed time' : 'time now'} ${window.label}. Usual frequency from ${age}, not live`;
}
