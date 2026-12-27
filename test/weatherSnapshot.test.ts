import { expect, test } from 'vitest';
import { weatherOf } from '../src/core/weather';
import { gripOf } from '../src/core/conditions';

test('weather fallback, fog and snow traction', () => {
  const snapshot = { temperature_2m: 0, precipitation: 0, snowfall: 0, visibility: 800, cloud_cover: 70, wind_speed_10m: 15 };
  expect(weatherOf(snapshot)).toBe('fog');
  expect(() => weatherOf({ ...snapshot, visibility: NaN })).toThrow();
  snapshot.snowfall = 1;
  expect(gripOf({ daytime: 'day', weather: weatherOf(snapshot), snapshot })).toBeLessThan(0.62);
});
