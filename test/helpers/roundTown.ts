import { Network, Town, type NodeDefinition, type RoadDefinition } from '../../src/core/town';

/** Metres from the middle of a roundabout to its neighbours */
const FAR = 110;

/** One roundabout with an arm in each of these directions (degrees, clockwise from the north); an outer ring joins their ends. */
export function roundabout(directions: readonly number[], radius: number, more: { oneway?: readonly number[]; out?: readonly number[] } = {}) {
  const nodes: NodeDefinition[] = [{ x: 0, z: 0, control: 'signs', round: { radius } }];
  const roads: RoadDefinition[] = [];
  directions.forEach((d, k) => {
    const a = (d * Math.PI) / 180;
    nodes.push({ x: Math.sin(a) * FAR, z: -Math.cos(a) * FAR, control: 'right' });
    const oneway = more.oneway?.includes(d) || more.out?.includes(d);
    roads.push({ ...(more.out?.includes(d) ? { from: 0, to: k + 1 } : { from: k + 1, to: 0 }), limit: 50, oneway, name: `Arm ${d}` });
  });
  return new Network(nodes, roads);
}

/** A small town with three roundabouts of different sizes and one normal junction */
function build() {
  const network = new Network(
    [
      { x: 0, z: 0, control: 'signs', round: { radius: 12 } },
      { x: 0, z: -170, control: 'signs', round: { radius: 7.5 } },
      { x: 190, z: 10, control: 'signs', round: { radius: 17 } },
      { x: 180, z: -180, control: 'right' },
      { x: 10, z: 180, control: 'right' },
      { x: -170, z: 0, control: 'signs', priority: [6, 7], minor: 'yield' },
      { x: -170, z: -170, control: 'right' },
      { x: -170, z: 175, control: 'right' },
      { x: 200, z: 190, control: 'right' },
    ],
    [
      { from: 0, to: 1, limit: 50, name: 'Nordstraße' }, { from: 0, to: 2, limit: 50, name: 'Oststraße' }, { from: 0, to: 4, limit: 50, name: 'Südstraße' }, { from: 0, to: 5, limit: 50, name: 'Weststraße' },
      { from: 1, to: 3, limit: 50, name: 'Am Bach' }, { from: 1, to: 6, limit: 50, name: 'Am Wald' },
      { from: 2, to: 3, limit: 50, name: 'Am Feld' }, { from: 2, to: 8, limit: 50, name: 'Am See' },
      { from: 5, to: 6, limit: 50, name: 'Hauptstraße' }, { from: 5, to: 7, limit: 50, name: 'Hauptstraße' },
      { from: 4, to: 7, limit: 30, name: 'Parkweg' }, { from: 4, to: 8, limit: 30, name: 'Parkweg' },
    ],
  );
  return new Town({ name: 'Round town', network, buildings: [], crossings: [{ road: 3, along: 90 }, { road: 5, along: 85 }], start: { from: 4, to: 0, along: 25 }, cars: 14 });
}

export const ROUND_TOWN = build();
