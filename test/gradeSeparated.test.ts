import { describe, expect, it } from 'vitest';
import { bridgesOver, straightOnly } from '../tools/gradeSeparated.mjs';

const place = ({ lat, lon }: { lat: number; lon: number }) => ({ x: lon, z: lat });
const way = (name: string, points: [number, number, number][], tags = {}) => ({
  tags: { name, ...tags }, nodes: points.map(([id]) => id), geometry: points.map(([, lon, lat]) => ({ lon, lat })),
});
const over = way('Brücke', [[1, -100, 0], [2, 100, 0]], { bridge: 'yes', layer: '1' });
const below = way('Unten', [[3, 0, -100], [4, 0, 100]]);
const arms = (names: string[]) => () => names.map((name, edge) => ({ name, edge, heading: (edge * Math.PI) / 2 }));

describe('streets on two levels', () => {
  it('finds a bridge over a street, and only allows straight on in the junction of the game', () => {
    const bridges = bridgesOver([over, below], place);
    expect(bridges).toEqual([{ x: 0, z: 0, names: ['Brücke', 'Unten'] }]);
    const straight = straightOnly(bridges, [['n', { x: 4, z: 3 }], ['m', { x: 90, z: 0 }]], arms(['Unten', 'Brücke', 'Unten', 'Brücke']));
    expect([...straight.get('n')!]).toEqual([[1, 3], [3, 1], [0, 2], [2, 0]]);
    expect(straight.size).toBe(1);
  });
  it('leaves real junctions alone', () => {
    const [a, b] = [way('Brücke', [[1, -100, 0], [9, 0, 0], [2, 100, 0]], { bridge: 'yes' }), way('Unten', [[3, 0, -100], [9, 0, 0], [4, 0, 100]])];
    expect(bridgesOver([a, b], place)).toEqual([]);
    // Two lines that cross without any sign of a bridge are a mistake in the map, not a bridge.
    expect(bridgesOver([way('Oben', [[1, -100, 0], [2, 100, 0]]), below], place)).toEqual([]);
    // A real junction 20 m beside the bridge
    const beside = way('Rampe', [[5, 20, 0], [6, 60, 60]]);
    expect(bridgesOver([way('Brücke', [[1, -100, 0], [5, 20, 0], [2, 100, 0]], { bridge: 'yes' }), below, beside], place)).toEqual([]);
  });
  it('does nothing when the junction in the game is another one than the bridge', () => {
    const bridges = bridgesOver([over, below], place);
    for (const names of [['Unten', 'Brücke', 'Unten'], ['Unten', 'Brücke', 'Unten', 'Andere'], ['Unten', 'Unten', 'Brücke', 'Brücke']])
      expect(straightOnly(bridges, [['n', { x: 0, z: 0 }]], arms(names)).size).toBe(0);
    expect(straightOnly(bridges, [['n', { x: 0, z: 0 }], ['m', { x: 20, z: 0 }]], arms(['Unten', 'Brücke', 'Unten', 'Brücke'])).size).toBe(0);
  });
});
