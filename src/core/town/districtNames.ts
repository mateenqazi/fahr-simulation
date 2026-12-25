export const FIRST_PLACE = 'Westend-Süd';

/** Keep saved games from the original Westend and city maps usable. */
export function districtName(name: string) {
  if (name === 'frankfurt') return FIRST_PLACE;
  if (name === 'Sachsenhausen') return 'Sachsenhausen-Nord';
  if (name === 'Riedberg' || name === 'Kalbach') return 'Kalbach-Riedberg';
  return name.replace(/^(Westend|Nordend|Sachsenhausen) /, '$1-');
}
