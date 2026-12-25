// Places in metres: x to the east, z to the south
export const ORIGIN = { lat: 50.1185, lon: 8.663 };
const phi = (ORIGIN.lat * Math.PI) / 180;
const PER_LAT = 111132.92 - 559.82 * Math.cos(2 * phi) + 1.175 * Math.cos(4 * phi);
const PER_LON = 111412.84 * Math.cos(phi) - 93.5 * Math.cos(3 * phi);
export const place = ({ lat, lon }) => ({ x: (lon - ORIGIN.lon) * PER_LON, z: -(lat - ORIGIN.lat) * PER_LAT });
