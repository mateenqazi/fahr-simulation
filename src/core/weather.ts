export interface Snapshot {
  temperature_2m: number;
  precipitation: number;
  snowfall: number;
  cloud_cover: number;
  visibility: number;
  wind_speed_10m: number;
}
const fields = ['temperature_2m', 'precipitation', 'snowfall', 'cloud_cover', 'visibility', 'wind_speed_10m'] as const;

export function weatherOf(s: Snapshot) {
  if (!s || !fields.every(k => Number.isFinite(s[k])) || s.visibility < 0 || s.cloud_cover < 0 || s.cloud_cover > 100)
    throw new Error('Invalid weather snapshot');
  return s.snowfall > 0 || s.precipitation > 0 ? 'rain' : s.visibility < 1000 ? 'fog' : 'clear';
}

export async function frankfurtWeather() {
  const response = await fetch('https://api.open-meteo.com/v1/forecast?latitude=50.1185&longitude=8.663&current=' + fields.join(','),
    { signal: AbortSignal.timeout(6000), referrerPolicy: 'no-referrer' });
  if (!response.ok) throw new Error('Weather unavailable');
  const snapshot: Snapshot = (await response.json()).current;
  weatherOf(snapshot);
  return snapshot;
}
