import type { Damage } from '../../core/car/damage';
import { buildBody } from '../car/body';
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { lookOf, type CarModel } from '../../core/car';
import type { Town } from '../../core/town';
import { CAR_DETAILS, carPaint, dusty, FAR_GLASS } from '../car/materials';
import { plateOf, Plates } from '../car/plates';
import type { CarLevel, CarLevels } from '../models/carModel';

/** Cars are drawn up to this distance in metres; nearer than `FINE`, with a better model. */
const VISIBLE = 190;
const FINE = 40;
/** Number plates are drawn up to here, on at most so many ends of cars. */
const PLATES = { far: 48, most: 320 };
/** The lists are made anew when the driver has moved this far. */
const STEP = 5;

interface Pool {
  meshes: THREE.InstancedMesh[];
  paint: THREE.InstancedMesh;
  used: number;
}

function buildPool(scene: THREE.Scene, level: CarLevel, most: number): Pool {
  const { paint, glass, ...others } = level.parts;
  const wheels = level.wheels.map(({ geometry, position }) => geometry.clone().translate(position.x, position.y, position.z));
  const make = (geometry: THREE.BufferGeometry, material: THREE.Material, shadow: boolean) => {
    const mesh = new THREE.InstancedMesh(geometry, material, most);
    mesh.castShadow = shadow;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    mesh.count = 0;
    scene.add(mesh);
    return mesh;
  };
  const body = make(paint!, carPaint('#ffffff', level.shade), true);
  body.setColorAt(0, new THREE.Color());
  return { paint: body, meshes: [body, make(glass!, FAR_GLASS, false), make(mergeGeometries([...Object.values(others), ...wheels])!, CAR_DETAILS, false)], used: 0 };
}

/** Cars beside the road. Only those around the driver are drawn. */
export function addParkedCars(scene: THREE.Scene, town: Town, models: CarLevels) {
  if (!town.squares) return () => {};
  const pools = Object.fromEntries((Object.keys(models) as CarModel[]).map((model) => {
    const levels = models[model];
    const far = buildPool(scene, levels[levels.length - 1], 160);
    return [model, { far, fine: levels.length > 2 ? buildPool(scene, levels[levels.length - 2], 40) : far }];
  })) as Record<CarModel, { far: Pool; fine: Pool }>;
  const all = [...new Set(Object.values(pools).flatMap((p) => [p.far, p.fine]))];
  const plates = new Plates(PLATES.most);
  scene.add(plates.mesh);
  const place = new THREE.Matrix4();
  const paint = new THREE.Color();
  let last = { x: Infinity, z: Infinity };
  // Keep the large undamaged fleet instanced. Only damaged cars need individual geometry.
  const individual = new Map<string, ReturnType<typeof buildBody>>();
  let previous: Damage | undefined, revision = -1, night = town.isNight;
  return (x: number, z: number, damage?: Damage) => {
    if (previous === damage && night === town.isNight && revision === (damage?.revision ?? -1) && Math.hypot(x - last.x, z - last.z) < STEP) return;
    previous = damage;
    night = town.isNight;
    revision = damage?.revision ?? -1;
    const visible = new Set<string>();
    last = { x, z };
    all.forEach((pool) => (pool.used = 0));
    plates.begin();
    for (const car of town.parkedNear({ x, z }, VISIBLE)) {
      const far = Math.hypot(car.x - x, car.z - z);
      if (far > VISIBLE) continue;
      const { paint: color, dirt, seed } = lookOf(car, false);
      const dents = damage?.get(car);
      if (far < PLATES.far) plates.put(plateOf(seed), car.model, car, dents);
      if (dents) {
        const key = car.x + '/' + car.z;
        visible.add(key);
        let body = individual.get(key);
        if (!body) {
          body = buildBody(models[car.model], color, false);
          body.group.position.set(car.x, car.up ?? 0, car.z);
          body.group.rotation.y = -car.heading;
          body.paint(color, dirt);
          individual.set(key, body);
          scene.add(body.group);
        }
        body.damage(dents);
        continue;
      }
      const pool = pools[car.model][far < FINE ? 'fine' : 'far'];
      if (pool.used >= pool.paint.instanceMatrix.count) continue;
      place.makeRotationY(-car.heading).setPosition(car.x, car.up ?? 0, car.z);
      for (const mesh of pool.meshes) mesh.setMatrixAt(pool.used, place);
      pool.paint.setColorAt(pool.used++, dusty(paint.set(color), dirt));
    }
    for (const [key, body] of individual) {
      if (visible.has(key)) continue;
      body.damage();
      scene.remove(body.group);
      individual.delete(key);
    }
    for (const pool of all) {
      for (const mesh of pool.meshes) {
        mesh.count = pool.used;
        mesh.instanceMatrix.needsUpdate = true;
      }
      pool.paint.instanceColor!.needsUpdate = true;
    }
    plates.end();
  };
}
