// Reads the uncompressed 32 bit GeoTIFF files that the terrain service of Hesse delivers. Other kinds are refused.
import { readFileSync } from 'node:fs';

export function readTerrain(file) {
  const b = readFileSync(file);
  if (b.toString('latin1', 0, 2) !== 'II' || b.readUInt16LE(2) !== 42) throw new Error('Expected a little-endian TIFF');
  const tags = new Map();
  const first = b.readUInt32LE(4);
  const SIZES = { 2: 1, 3: 2, 4: 4, 12: 8 };
  for (let k = 0; k < b.readUInt16LE(first); k++) {
    const at = first + 2 + 12 * k;
    const [type, count] = [b.readUInt16LE(at + 2), b.readUInt32LE(at + 4)];
    const size = SIZES[type];
    const from = size * count > 4 ? b.readUInt32LE(at + 8) : at + 8;
    const read = { 2: (o) => b[o], 3: (o) => b.readUInt16LE(o), 4: (o) => b.readUInt32LE(o), 12: (o) => b.readDoubleLE(o) }[type];
    if (read) tags.set(b.readUInt16LE(at), Array.from({ length: count }, (_, n) => read(from + n * size)));
  }
  const one = (tag, otherwise) => tags.get(tag)?.[0] ?? otherwise;
  const [width, height] = [one(256), one(257)];
  if (one(258) !== 32 || one(259, 1) !== 1 || one(339) !== 3 || one(277, 1) !== 1) throw new Error('Expected one band of uncompressed 32 bit floats');
  const keys = tags.get(34735) ?? [];
  // Key 3072 is the grid of the map: 25832 is ETRS89 / UTM 32N
  const crs = keys[keys.findIndex((v, k) => k % 4 === 0 && v === 3072) + 3];
  if (crs !== 25832) throw new Error(`Expected EPSG:25832, not ${crs}`);
  const [step] = tags.get(33550);
  const [, , , east, north] = tags.get(33922);
  const none = Number(String.fromCharCode(...(tags.get(42113) ?? [])).replace('\0', ''));
  const rows = one(278, height), data = new Float32Array(width * height);
  tags.get(273).forEach((from, strip) => {
    for (let k = 0; k < Math.min(rows, height - strip * rows) * width; k++) data[strip * rows * width + k] = b.readFloatLE(from + 4 * k);
  });
  /** The measured height at the middle of a cell; column to the east, row to the south */
  const at = (column, row) => {
    if (column < 0 || row < 0 || column >= width || row >= height) return null;
    const v = data[row * width + column];
    return v === none || !Number.isFinite(v) ? null : v;
  };
  return { width, height, step, east, north, at, data };
}
