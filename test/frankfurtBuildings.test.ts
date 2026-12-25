import { readFileSync } from 'node:fs';
import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import type { Block, CityFiles } from '../src/core/town';
import { sidesOf } from '../src/render/town/blocks/plan';
import { drawRoof, roofPlan } from '../src/render/town/blocks/roofs';
import { ViewCamera } from '../src/render/ViewCamera';
import { ABOVE_ALL_CAMERAS, towerGeometry } from '../src/render/town/blocks/skyline';
import { Surfaces } from '../src/render/town/blocks/surfaces';
import { frankfurt } from './helpers/city';

const rectangle = [{ x: 0, z: 0 }, { x: 16, z: 0 }, { x: 16, z: 8 }, { x: 0, z: 8 }];
const house: Block = { outline: rectangle, kind: 'old', height: 7, style: 9, total: 11, rise: 3 };

function roof(block: Block) {
  const tiles = new Surfaces(), walls = new Surfaces();
  drawRoof(tiles, walls, block, roofPlan(block), new THREE.Color('white'));
  return [tiles.build(), walls.build()];
}

describe('Frankfurt roof geometry', () => {
  for (const form of ['gabled', 'hipped', 'pyramidal', 'mansard', 'skillion', 'flat'] as const) {
    it('closes the footprint at the measured height for ' + form + ' roofs', () => {
      let area = 0, peak = 0;
      for (const geometry of roof({ ...house, roof: form })) {
        for (const attribute of Object.values(geometry.attributes)) expect(attribute.array.every(Number.isFinite)).toBe(true);
        const p = geometry.attributes.position;
        const index = geometry.getIndex();
        for (let i = 0; i < (index?.count ?? p.count); i += 3) {
          const [a, b, c] = [i, i + 1, i + 2].map(n => new THREE.Vector3().fromBufferAttribute(p, index?.getX(n) ?? n));
          peak = Math.max(peak, a.y, b.y, c.y);
          const normal = b.sub(a).cross(c.sub(a));
          expect(normal.y).toBeGreaterThanOrEqual(-1e-6);
          area += normal.y / 2;
        }
      }
      expect(peak).toBeCloseTo(11);
      expect(area).toBeCloseTo(128);
    });
  }

  it('keeps normals finite when two survey corners round to the same point', () => {
    const block = { ...house, outline: [rectangle[0], ...rectangle] };
    const sides = sidesOf(block, frankfurt());
    expect(sides.every(s => Number.isFinite(s.out.x) && Number.isFinite(s.out.z))).toBe(true);
    for (const mesh of roof(block)) expect(mesh.attributes.position.array.every(Number.isFinite)).toBe(true);
  });

  it('turns the ridge across the long axis only when requested', () => {
    for (const across of [false, true]) {
      const [geometry] = roof({ ...house, roof: 'gabled', across });
      const p = geometry.attributes.position;
      for (let i = 0; i < p.count; i++) if (p.getY(i) === 11) expect(across ? p.getX(i) : p.getZ(i)).toBe(across ? 8 : 4);
    }
  });

  it('uses the wall estimate when no total is mapped and avoids a roof on a low shed', () => {
    expect(roofPlan({ ...house, total: undefined })).toMatchObject({ eaves: 7, rise: 3 });
    expect(roofPlan({ ...house, total: 2.8, kind: 'shed' })).toMatchObject({ eaves: 2.8, rise: 0 });
  });
});

describe('Frankfurt architecture data', () => {
  it('leaves out only the roofs of towers that no camera can see', () => {
    const view = new ViewCamera();
    view.circleTown(3, { x: 0, z: 0 }, 900, true);
    expect(view.camera.position.y).toBeLessThan(ABOVE_ALL_CAMERAS - 5);
    const outline = [{ x: 0, z: 0 }, { x: 20, z: 0 }, { x: 20, z: 20 }, { x: 0, z: 20 }];
    const roofs = (height: number) => {
      const { normal } = towerGeometry([{ crown: 'office', style: 2, height, outline }]).trim.build().attributes;
      return Array.from({ length: normal.count }, (_, k) => normal.getY(k)).filter((y) => y > 0.9).length;
    };
    expect(roofs(70)).toBeGreaterThan(0);
    expect(roofs(120)).toBe(0);
  });

  it('shares each wall diagonal and keeps the winding of neighbouring roof triangles', () => {
    const faces = new Surfaces();
    const corners = [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0]];
    const uv = corners.map(p => p.slice(0, 2));
    const normal = [0, 0, 1];
    const paint = new THREE.Color('white');
    faces.triangle(corners.slice(0, 3), uv.slice(0, 3), normal, paint);
    faces.quad(corners, uv, normal, paint);
    faces.triangle(corners.slice(1), uv.slice(1), normal, paint);
    const geometry = faces.build();
    expect(geometry.attributes.position.count).toBe(10);
    expect(Array.from(geometry.index!.array)).toEqual([0, 1, 2, 3, 4, 5, 3, 5, 6, 7, 8, 9]);
  });

  it('grounds every tower on its mapped corners, including the Europaturm pedestal', () => {
    for (const tower of frankfurt().squares!.skyline!) {
      const { glass, trim } = towerGeometry([tower]);
      const body = tower.crown === 'europa' ? trim : glass;
      const positions = body.build().attributes.position;
      const base = new Set<string>();
      for (let i = 0; i < positions.count; i++) {
        if (positions.getY(i) === 0) base.add(`${positions.getX(i)},${positions.getZ(i)}`);
      }
      const corners = tower.outline.map(p => `${Math.fround(p.x)},${Math.fround(p.z)}`);
      expect(base).toEqual(new Set(corners));
    }
  });

  it('pairs each skyline mesh with one collision footprint and keeps the skyline compact', async () => {
    const town = frankfurt();
    const towers = town.squares!.skyline!;
    expect(towers.map(t => t.crown)).toEqual(expect.arrayContaining(['messe', 'commerzbank', 'main', 'westend', 'europa']));
    const streets: CityFiles['streets'] = JSON.parse(readFileSync('public/maps/frankfurt/streets.json', 'utf8'));
    const matches = new Set(towers.map(t => JSON.stringify(t.outline)));
    let count = 0, measurements = 0;
    for (const [key, entries] of Object.entries(streets.architecture!)) {
      const { blocks } = await town.squares!.load(key);
      for (const [i, detail] of Object.entries(entries)) {
        const block = blocks[Number(i)];
        if (!block || block.roof !== detail.roof || block.total !== detail.total) throw new Error('Unmatched building in ' + key);
        if (block.total) measurements++;
        if (block.tower && !matches.delete(JSON.stringify(block.outline))) throw new Error('Missing tower in ' + key);
        count++;
      }
    }
    expect(matches.size).toBe(0);
    expect(count).toBeGreaterThan(30000);
    expect(measurements).toBeGreaterThan(8000);
    const { glass, trim } = towerGeometry(towers);
    for (const batch of [glass, trim]) {
      const geometry = batch.build();
      for (const a of Object.values(geometry.attributes)) expect(a.array.every(Number.isFinite)).toBe(true);
      const count = geometry.attributes.position.count;
      expect(geometry.index?.array.every(i => i < count)).toBe(true);
      expect(count).toBeLessThan(40000);
    }
  });
});
