import { describe, expect, it } from 'vitest';
import { isInside, type Block, type Point, type Town } from '../src/core/town';
import { LANDMARKS, landmarksOf, replacesBlock } from '../src/render/town/landmarks';
import { Kit } from '../src/render/town/landmarks/kit';
import { domTower } from '../src/render/town/landmarks/towers';
import { towerGeometry, twinTowers } from '../src/render/town/blocks/skyline';
import { PLAZAS, plazaShape } from '../src/render/town/landmarks/plazas';
import { frankfurt } from './helpers/city';

const town = frankfurt();

/** Metres from a place to the edge of the next road; below 0, it lies on the road */
const toRoad = (p: Point) => {
  const { road, far } = town.network.locate(p);
  return far - road.half;
};

describe('landmarks of Frankfurt', () => {
  for (const landmark of LANDMARKS) {
    it(landmark.name + ' stands on its ground plan and beside the road', async () => {
      // The buildings may begin in the square beside the one of the place itself.
      const around: Block[] = [];
      const [i, j] = town.squareAt(landmark.stands[0]);
      let found: ReturnType<typeof landmarksOf> = [];
      for (let a = i - 1; a <= i + 1; a++) for (let b = j - 1; b <= j + 1; b++) {
        if (!town.squares!.has(`${a}_${b}`)) continue;
        const blocks = (await town.squares!.load(`${a}_${b}`)).blocks;
        around.push(...blocks);
        found.push(...landmarksOf(blocks).filter(([l]) => l === landmark));
      }
      // Exactly one square of the city draws it.
      expect(found).toHaveLength(1);
      const [[, outlines]] = found;
      expect(outlines).toHaveLength(landmark.stands.length);
      expect(new Set(outlines).size).toBe(landmark.stands.length);
      const replaced = around.filter((b) => replacesBlock(town, b) && landmark.stands.some((p) => isInside(p, b.outline)));
      expect(replaced.map((b) => b.outline)).toEqual(expect.arrayContaining([...outlines]));
      expect(replaced).toHaveLength(outlines.length);

      const kit = new Kit();
      let steps = 0;
      for (const _ of landmark.build(kit, outlines)) steps++;
      expect(steps).toBeGreaterThan(0);
      let triangles = 0, low = Infinity, high = -Infinity, bent = 0, outside = 0;
      const box = { x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity };
      const corners = outlines.flat();
      const near = 7;
      for (const c of corners) Object.assign(box, { x0: Math.min(box.x0, c.x), x1: Math.max(box.x1, c.x), z0: Math.min(box.z0, c.z), z1: Math.max(box.z1, c.z) });
      const roads = new Set<string>();
      for (const { geometry } of kit.build()) {
        const { position, normal, color, uv } = geometry.attributes;
        for (const a of [position, normal, color, uv]) expect(a.array.every(Number.isFinite)).toBe(true);
        triangles += position.count / 3;
        for (let k = 0; k < position.count; k++) {
          const [x, y, z] = [position.getX(k), position.getY(k), position.getZ(k)];
          low = Math.min(low, y);
          high = Math.max(high, y);
          if (Math.abs(Math.hypot(normal.getX(k), normal.getY(k), normal.getZ(k)) - 1) > 0.001) bent++;
          // Only roofs and ledges reach a little over the plan; the fountain stands in front of the houses.
          if (landmark.name.startsWith('Ostzeile') && x < box.x0 - 5) continue;
          if (x < box.x0 - near || x > box.x1 + near || z < box.z0 - near || z > box.z1 + near) outside++;
          if (y < 5) roads.add(Math.round(x * 2) / 2 + ',' + Math.round(z * 2) / 2);
        }
      }
      expect({ bent, outside }).toEqual({ bent: 0, outside: 0 });
      expect(low).toBeGreaterThanOrEqual(-0.01);
      expect(low).toBeLessThan(0.2);
      expect(high).toBeGreaterThan(landmark.height - 2.5);
      expect(high).toBeLessThan(landmark.height + 2.5);
      expect(triangles, landmark.name).toBeLessThan(15000);
      const onRoad = [...roads].filter((place) => {
        const [x, z] = place.split(',').map(Number);
        return toRoad({ x, z }) < 0.2;
      });
      expect(onRoad).toEqual([]);
    });
  }

  it('puts the known crowns on the towers of the map and the twin towers on their own plan', async () => {
    const skyline = town.squares!.skyline!;
    const top = (x: number, z: number) => {
      const tower = skyline.filter((t) => isInside({ x, z }, t.outline));
      expect(tower).toHaveLength(1);
      const { glass, trim, glow } = towerGeometry(tower);
      return Math.max(...[glass, trim, glow].filter((b) => !b.empty).map((b) => {
        const g = b.build();
        for (const a of Object.values(g.attributes)) expect(a.array.every(Number.isFinite)).toBe(true);
        g.computeBoundingBox();
        return g.boundingBox!.max.y;
      }));
    };
    for (const [x, z, height] of [[2890, 1050, 185], [720, 772, 190], [712, 880, 170], [258, 640, 186], [510, 262, 170], [674, 802, 115], [440, 982, 166], [2197, 2372, 140], [-735, 681, 258], [812, 815, 300], [655, 670, 240]])
      expect(Math.abs(top(x, z) - height)).toBeLessThan(1);
    const base = (await town.squares!.load('0_1')).blocks.find((b) => isInside({ x: 380, z: 510 }, b.outline))!;
    const { position } = twinTowers().glass.build().attributes;
    for (let k = 0; k < position.count; k++) {
      // The corners of the towers lie on the edge of the plan; a little to the middle they are inside.
      const [x, z] = [position.getX(k), position.getZ(k)];
      const middle = z > 531 ? { x: 367, z: 558 } : { x: 421, z: 501 };
      expect(isInside({ x: x + (middle.x - x) * 0.06, z: z + (middle.z - z) * 0.06 }, base.outline)).toBe(true);
    }
    expect(Math.max(...Array.from({ length: position.count }, (_, k) => position.getY(k)))).toBe(155);
  });

  it('joins the two parts of the cathedral tower', () => {
    let [low, high] = [Infinity, -Infinity];
    for (const { geometry } of domTower()) {
      geometry.computeBoundingBox();
      low = Math.min(low, geometry.boundingBox!.min.y);
      high = Math.max(high, geometry.boundingBox!.max.y);
    }
    expect(low).toBe(39);
    expect(high).toBeCloseTo(95, 0);
  });

  it('leaves all other buildings alone', async () => {
    let count = 0;
    for (const key of ['3_2', '2_1', '1_0', '0_3', '7_2', '2_0', '-3_1', '4_2', '3_3', '2_4', '-21_5', '1_-3', '-3_14']) count += (await town.squares!.load(key)).blocks.filter((b) => replacesBlock(town, b)).length;
    expect(count).toBe(LANDMARKS.reduce((sum, l) => sum + l.stands.length, 0));
  });

  it('does nothing in the practice town', () => {
    const block = { outline: [{ x: 1310, z: 890 }, { x: 1350, z: 890 }, { x: 1350, z: 915 }, { x: 1310, z: 915 }] } as Block;
    expect(replacesBlock({ squares: undefined } as Town, block)).toBe(false);
  });

  it('paves the squares without covering a road', () => {
    for (const plaza of PLAZAS) {
      expect(plazaShape(plaza).attributes.position.array.every(Number.isFinite)).toBe(true);
      plaza.line.forEach(([x, z], k) => {
        const [a, b] = plaza.line[(k + 1) % plaza.line.length];
        const steps = Math.ceil(Math.hypot(a - x, b - z));
        for (let n = 0; n < steps; n++) expect(toRoad({ x: x + ((a - x) * n) / steps, z: z + ((b - z) * n) / steps }), plaza.name + ' ' + k).toBeGreaterThan(1);
      });
    }
  });
});
