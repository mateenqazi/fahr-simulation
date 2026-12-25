import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { cutOut, facesOf, type Box, type Point } from '../src/core/town';
import { wideLand, withoutCuts } from '../src/render/town/ground';
import { frankfurt } from './helpers/city';

const areaOf = (line: Point[]) => Math.abs(line.reduce((sum, p, k) => sum + p.x * line[(k + 1) % line.length].z - line[(k + 1) % line.length].x * p.z, 0)) / 2;

describe('wide land that is cut into squares', () => {
  it('is drawn without gaps and without covering anything twice', () => {
    const town = frankfurt();
    const lands = facesOf(town.network).filter((f) => f.isOutside || f.links.length > 60).map((f) => wideLand(f, town));
    expect(lands.length).toBeGreaterThan(3);
    let wrong = 0;
    let all = 0;
    for (let x = -13600; x < 10000; x += 1200)
      for (let z = -11200; z < 11000; z += 1200) {
        const box: Box = [x, x + 400, z, z + 400];
        for (const land of lands)
          for (const line of land) {
            const part = cutOut(line, box);
            if (part.length < 3) continue;
            const points = part.map((p) => new THREE.Vector2(p.x, p.z));
            const drawn = THREE.ShapeUtils.triangulateShape(points, []).reduce((sum, t) => sum + areaOf(t.map((k) => ({ x: points[k].x, z: points[k].y }))), 0);
            all += areaOf(part);
            wrong += Math.abs(drawn - areaOf(part));
          }
      }
    expect(all).toBeGreaterThan(1e6);
    expect(wrong / all).toBeLessThan(0.002);
  }, 180000);

  it('has no walls where it is cut, because they would stand on the roads', () => {
    const box: Box = [0, 400, 0, 400];
    // The land goes on behind the square in the west and in the south.
    const shape = new THREE.Shape([[0, 100], [250, 100], [250, 400], [0, 400]].map(([x, z]) => new THREE.Vector2(x, z)));
    const solid = () => new THREE.ExtrudeGeometry(shape, { depth: 0.12, bevelEnabled: false }).rotateX(Math.PI / 2).translate(0, 0.12, 0);
    const wallsOf = (g: THREE.BufferGeometry) => {
      const [p, n] = [g.getAttribute('position'), g.getAttribute('normal')];
      const walls = new Set<string>();
      for (let k = 0; k < p.count; k += 3) if (Math.abs(n.getY(k)) < 0.5) walls.add(`${Math.round(n.getX(k))} ${Math.round(n.getZ(k))}`);
      return walls;
    };
    expect(wallsOf(solid()).size).toBe(4);
    const open = withoutCuts(solid() as unknown as Parameters<typeof withoutCuts>[0], box);
    expect(wallsOf(open).size).toBe(2);
    // The top and the bottom are still complete.
    expect(open.getAttribute('position').count).toBe(solid().getAttribute('position').count - 12);
  });
});
