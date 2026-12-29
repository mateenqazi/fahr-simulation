// Places of the game in the official grid of Germany, ETRS89 / UTM zone 32 north (EPSG:25832), in metres.
// Krüger's series for the GRS80 ellipsoid; within Frankfurt it is exact to less than a millimetre.
import { ORIGIN, place } from './coordinates.mjs';

const A = 6378137, F = 1 / 298.257222101, K0 = 0.9996, EAST = 500000, LON0 = (9 * Math.PI) / 180;
const N = F / (2 - F), E = Math.sqrt(F * (2 - F));
const R = (A / (1 + N)) * (1 + N ** 2 / 4 + N ** 4 / 64);
const ALPHA = [N / 2 - (2 * N ** 2) / 3 + (5 * N ** 3) / 16, (13 * N ** 2) / 48 - (3 * N ** 3) / 5, (61 * N ** 3) / 240];

export function utm({ lat, lon }) {
  const phi = (lat * Math.PI) / 180, l = (lon * Math.PI) / 180 - LON0;
  const t = Math.sinh(Math.atanh(Math.sin(phi)) - E * Math.atanh(E * Math.sin(phi)));
  const xi = Math.atan2(t, Math.cos(l)), eta = Math.atanh(Math.sin(l) / Math.hypot(1, t));
  const sum = (f) => ALPHA.reduce((s, a, k) => s + a * f(2 * (k + 1)), 0);
  return {
    east: EAST + K0 * R * (eta + sum((j) => Math.cos(j * xi) * Math.sinh(j * eta))),
    north: K0 * R * (xi + sum((j) => Math.sin(j * xi) * Math.cosh(j * eta))),
  };
}

const unit = place({ lat: ORIGIN.lat + 1, lon: ORIGIN.lon + 1 });
/** From metres of the game, x to the east and z to the south */
export const utmOf = ({ x, z }) => utm({ lat: ORIGIN.lat - z / -unit.z, lon: ORIGIN.lon + x / unit.x });
