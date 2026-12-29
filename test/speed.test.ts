import * as THREE from 'three/webgpu';
import { renderGroup } from 'three/tsl';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { nextTurn, withoutPauses } from '../src/render/compile';
import { LIVE } from '../src/render/conditions';
import { BEAM } from '../src/render/car/headlight';
import { CAR_DETAILS, carPaint, lampMaterial } from '../src/render/car/materials';
import { restWhileHidden, standStill } from '../src/render/matrices';
import { dress, OUTFITS } from '../src/render/people/clothes';
import { onlySharedChanges } from '../src/render/sharedChanges';
import { groundMaterial } from '../src/render/surfaces/groundMaterial';
import { surface } from '../src/render/surfaces/library';
import { RECIPES, type SurfaceName } from '../src/render/surfaces/recipes';
import { Looks } from '../src/render/town/Looks';
import { growTree, SPECIES } from '../src/render/town/trees';

/** Does three.js look at an object with this material only when the object has changed? */
const isFast = (material: THREE.Material) => {
  const builder = { material, object: new THREE.Mesh(), context: {}, renderer: {} } as unknown as THREE.NodeBuilder;
  return !(material as THREE.NodeMaterial).setupObserver(builder).hasNode;
};

describe('things that never move', () => {
  it('are placed once, and again when what they stand on moves', () => {
    const [scene, street, house] = [new THREE.Scene(), new THREE.Group(), new THREE.Mesh()];
    scene.add(street.add(house));
    house.position.x = 3;
    standStill(street);
    scene.updateMatrixWorld();
    expect(house.matrixWorld.elements[12]).toBe(3);
    const placed = vi.spyOn(house, 'updateMatrixWorld');
    scene.matrixAutoUpdate = false;
    scene.updateMatrixWorld();
    expect(placed).not.toHaveBeenCalled();
    scene.position.x = 10;
    scene.updateMatrix();
    scene.updateMatrixWorld(true);
    expect(house.matrixWorld.elements[12]).toBe(13);
  });

  it('are left out while hidden and right as soon as they are seen again', () => {
    const [person, figure, hand] = [new THREE.Group(), new THREE.Group(), new THREE.Object3D()];
    person.add(figure.add(hand));
    restWhileHidden(figure);
    figure.visible = false;
    person.position.x = 5;
    person.updateMatrixWorld();
    expect(hand.matrixWorld.elements[12]).toBe(0);
    figure.visible = true;
    person.updateMatrixWorld();
    expect(hand.matrixWorld.elements[12]).toBe(5);
  });
});

describe('materials of the town', () => {
  it('change only through values that are written once for each picture', () => {
    for (const [name, value] of Object.entries({ ...LIVE, ...BEAM })) expect(value.groupNode, name).toBe(renderGroup);
  });

  it('are looked at again only when an object changes, but not those with values of their own', () => {
    const road = groundMaterial(surface('asphalt'));
    expect(isFast(road)).toBe(false);
    onlySharedChanges(road);
    expect(isFast(road)).toBe(true);
    // The land map goes with the driver.
    const lawn = groundMaterial(surface('grass'), { land: LIVE.horizon as never });
    onlySharedChanges(lawn);
    expect(isFast(lawn)).toBe(false);
    expect(isFast(CAR_DETAILS)).toBe(true);
    expect(isFast(carPaint('#ffffff'))).toBe(true);
  });

  it('are shared by equal things, so that nobody needs a new shader', () => {
    const [geometry, source] = [new THREE.BoxGeometry(1, 2, 1), new THREE.MeshStandardMaterial({ map: new THREE.Texture() })];
    expect(dress(source, geometry, OUTFITS[3])).toBe(dress(source, geometry, OUTFITS[3]));
    expect(dress(source, geometry, OUTFITS[4])).not.toBe(dress(source, geometry, OUTFITS[3]));
    const shade = new THREE.Texture();
    expect(carPaint('#ff0000', shade).aoNode).toBe(carPaint('#0000ff', shade).aoNode);
    const [a, b] = [lampMaterial('#111111', '#ff0000'), lampMaterial('#111111', '#ff0000')];
    a.level.value = 2;
    expect([a.level.value, a.material.emissiveIntensity, b.level.value]).toEqual([2, 2, 0]);
  });
});

describe('new streets', () => {
  it('show only what looks like nothing before while it is prepared, and then all as it was', () => {
    const [root, fine] = [new THREE.Group(), new THREE.Group()];
    const [stone, wood] = [new THREE.MeshStandardMaterial(), new THREE.MeshStandardMaterial()];
    const wall = new THREE.Mesh(new THREE.BoxGeometry(), stone), door = new THREE.Mesh(new THREE.BoxGeometry(), wood);
    fine.visible = false;
    root.add(wall, fine.add(door));
    const looks = new Looks();
    const seen = () => [wall.visible, fine.visible, door.visible];
    expect(looks.onlyNew(root, seen)).toEqual([true, true, true]);
    expect(seen()).toEqual([true, false, true]);
    expect(looks.onlyNew(root, seen)).toBeUndefined();
    const shaded = new THREE.Mesh(new THREE.BoxGeometry(), stone);
    shaded.receiveShadow = true;
    root.add(shaded);
    expect(looks.onlyNew(root, () => [...seen(), shaded.visible])).toEqual([false, true, false, true]);
  });
});

describe('work before the first picture', () => {
  it('has a recipe for each surface that comes out the same every time', () => {
    for (const name of ['bark', 'cloth', 'brushed'] as SurfaceName[]) {
      const [a, b] = [RECIPES[name](), RECIPES[name]()];
      expect(a.color).toEqual(b.color);
      expect(a.shape).toEqual(b.shape);
      expect(surface(name).metres).toBe(a.metres);
      expect(surface(name)).toBe(surface(name));
    }
  });

  it('grows trees with whole leaves in one shape', () => {
    const { leaves } = growTree(SPECIES[0], 1);
    const { position, normal, uv, color } = leaves.attributes;
    for (const { count } of [position, normal, uv, color]) expect(count).toBe(SPECIES[0].cards * 4);
    expect(leaves.index!.count).toBe(SPECIES[0].cards * 6);
    expect(Math.max(...leaves.index!.array)).toBe(position.count - 1);
    leaves.computeBoundingBox();
    const { min, max } = leaves.boundingBox!;
    expect(min.y).toBeGreaterThan(0.8);
    expect(max.y).toBeLessThan(SPECIES[0].height + 1.5);
  });

  describe('waits of three.js', () => {
    let pictures = 0;
    const usual = (callback: FrameRequestCallback) => {
      pictures++;
      return setTimeout(() => callback(performance.now()), 16) as unknown as number;
    };
    beforeAll(() => {
      vi.stubGlobal('window', { requestAnimationFrame: usual });
      vi.stubGlobal('requestAnimationFrame', usual);
    });
    afterAll(() => void vi.unstubAllGlobals());
    const wait = () => new Promise<void>((done) => void window.requestAnimationFrame(() => done()));

    it('are mostly left out, and the page has its usual clock again', async () => {
      await withoutPauses(async () => {
        for (let k = 0; k < 40; k++) await wait();
      });
      expect(pictures).toBeLessThan(10);
      expect(window.requestAnimationFrame).toBe(usual);
      await expect(withoutPauses(() => Promise.reject(new Error('no')))).rejects.toThrow('no');
      expect(window.requestAnimationFrame).toBe(usual);
      await nextTurn();
    });
  });
});
