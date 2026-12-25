import { Network, Town, type Building } from '../../src/core/town';

/** A small town without any grid: slanted junctions, bent roads and roads through the middle. */
function build() {
  const network = new Network(
    [
      { x: 0, z: 0, control: 'right' },
      { x: 150, z: -40, control: 'signs', priority: [0, 2] },
      { x: 290, z: 20, control: 'right' },
      { x: 310, z: 170, control: 'signs', priority: [2, 4] },
      { x: 230, z: 290, control: 'right' },
      { x: 90, z: 270, control: 'signs', priority: [4, 6] },
      { x: -30, z: 150, control: 'signs', priority: [5, 0] },
      { x: 130, z: 120, control: 'light', first: [1, 5], shift: 4 },
    ],
    [
      { from: 0, to: 1, limit: 50 },
      { from: 1, to: 2, via: [{ x: 215, z: -70 }], limit: 50 },
      { from: 2, to: 3, limit: 50 },
      { from: 3, to: 4, via: [{ x: 320, z: 250 }], limit: 50 },
      { from: 4, to: 5, limit: 30 },
      { from: 5, to: 6, via: [{ x: 20, z: 280 }, { x: -40, z: 215 }], limit: 50 },
      { from: 6, to: 0, limit: 50 },
      { from: 7, to: 1, limit: 50 },
      { from: 7, to: 3, via: [{ x: 210, z: 100 }, { x: 250, z: 160 }], limit: 50 },
      { from: 7, to: 5, limit: 30 },
      { from: 7, to: 6, limit: 30 },
    ],
  );
  // Houses that look to the road, on both sides where there is room
  const buildings: Building[] = [];
  const corners = (b: Building) =>
    [-0.5, 0, 0.5].flatMap((w) => [-0.5, 0, 0.5].map((d) => {
      const [cos, sin] = [Math.cos(b.heading), Math.sin(b.heading)];
      return { x: b.x + w * b.width * cos - d * b.depth * sin, z: b.z + w * b.width * sin + d * b.depth * cos };
    }));
  for (const { path } of network.roads)
    for (let s = 32; s < path.length - 30; s += 19)
      for (const side of [-1, 1]) {
        const p = path.beside(s, side * 15);
        const heading = p.heading - (side * Math.PI) / 2;
        const house = { x: p.x, z: p.z, heading, width: 15, depth: 11, height: 9.5, style: buildings.length * 37 };
        const isFree = corners(house).every((c) => network.locate(c).far > 8);
        if (isFree && buildings.every((b) => Math.hypot(b.x - p.x, b.z - p.z) > 18.7)) buildings.push(house);
      }
  return new Town({ name: 'Crooked town', network, buildings, crossings: [{ road: 0, along: 80 }, { road: 5, along: 120 }, { road: 8, along: 100 }], start: { from: 5, to: 7, along: 25 } });
}

export const CROOKED_TOWN = build();
