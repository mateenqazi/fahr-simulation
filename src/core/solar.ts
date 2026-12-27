/** Approximate solar coordinates at Frankfurt centre from UTC, independent of browser timezone. */
export function solar(time: number) {
  const rad = Math.PI / 180;
  const days = time / 86400000 - 10957.5;
  const anomaly = (357.529 + 0.98560028 * days) * rad;
  const longitude = (280.459 + 0.98564736 * days + 1.915 * Math.sin(anomaly) + 0.02 * Math.sin(2 * anomaly)) * rad;
  const tilt = (23.439 - 0.00000036 * days) * rad;
  const ra = Math.atan2(Math.cos(tilt) * Math.sin(longitude), Math.cos(longitude));
  const dec = Math.asin(Math.sin(tilt) * Math.sin(longitude));
  const lat = 50.1185 * rad;
  const hour = (280.46061837 + 360.98564736629 * days + 8.663) * rad - ra;
  const x = -Math.cos(dec) * Math.sin(hour);
  const y = Math.sin(lat) * Math.sin(dec) + Math.cos(lat) * Math.cos(dec) * Math.cos(hour);
  const z = Math.sin(lat) * Math.cos(dec) * Math.cos(hour) - Math.cos(lat) * Math.sin(dec);
  const elevation = Math.asin(y) / rad;
  const daytime = elevation < -6 ? 'night' : elevation < 14 ? (x > 0 ? 'morning' : 'evening') : elevation > 40 ? 'noon' : 'day';
  return { from: [x, y, z] as [number, number, number], elevation, daytime } as const;
}
