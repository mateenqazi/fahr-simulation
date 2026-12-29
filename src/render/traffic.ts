import * as THREE from 'three/webgpu';
import { texture } from 'three/tsl';
import type { Damage } from '../core/car/damage';
import type { TrafficCar } from '../core/traffic';
import { isSpecial, lookOf, SPECIAL_MODELS, TAXI_PAINT, type CarModel, type SpecialModel } from '../core/car';
import { buildBody } from './car/body';
import { plateOf, Plates } from './car/plates';
import { buildSpecial } from './hazards/vehicles';
import { LIVE } from './conditions';
import { FLAT, type Pose, type Stand } from '../core/town';
import { canvasTexture } from './materials';
import { restWhileHidden } from './matrices';
import type { CarLevels } from './models/carModel';
import { once, onceShape } from './once';

const BLINK_PERIOD = 0.7;
/** Farther away in metres, a plate is only a white line of a few pixels. */
const PLATES = { far: 60, most: 48 };
/** Kinds of cyclists; see buildSpecial. */
const CYCLISTS = 12;
/** Height of the roof above the driver's head for the cars that are taxis, measured on the 3D models */
const ROOF: Partial<Record<CarModel, number>> = { sedan: 1.432, estate: 1.453 };

/** The yellow sign on the roof. It is lit when the taxi is free; here, all are free in the dark. */
function taxiSign(model: CarModel) {
  const mesh = new THREE.Mesh(onceShape('taxi sign', () => {
    const box = new THREE.BoxGeometry(0.42, 0.13, 0.12).translate(0, 0.075, 0);
    const { uv, normal } = box.attributes;
    // Text in front and behind, only the colour of the edge at the sides
    for (let k = 0; k < uv.count; k++) if (Math.abs(normal.getZ(k)) < 0.5) uv.setXY(k, 0.01, 0.04);
    return box;
  }), once('taxi sign material', () => {
    const map = canvasTexture(256, 80, (c) => {
      c.fillStyle = '#ffd21f';
      c.fillRect(0, 0, 256, 80);
      c.fillStyle = '#14161a';
      c.font = '800 66px Arial, sans-serif';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText('TAXI', 128, 44, 220);
    });
    const material = new THREE.MeshStandardNodeMaterial({ map, roughness: 0.4 });
    material.emissiveNode = texture(map).rgb.mul(LIVE.lamps).mul(0.9);
    return material;
  }));
  mesh.position.set(0, ROOF[model]!, 0.2);
  mesh.castShadow = true;
  return mesh;
}

type Body = Pick<ReturnType<typeof buildSpecial>, 'group' | 'update'> & Partial<Pick<ReturnType<typeof buildBody>, 'damage' | 'paint'>> & Pick<ReturnType<typeof buildSpecial>, 'bend'>;
interface Shown { body: Body; key: string; rolled: number; plate: string | null }

/** Draws the other cars. The bodies stay and are used again: for the next car of the same kind, and for the next drive. */
/** `standAt` says how a car stands on the ground there; the whole town is flat without it. */
export function buildTraffic(scene: THREE.Scene, models: CarLevels, standAt: (car: Pose, long: number) => Stand = () => FLAT) {
  const shown = new Map<TrafficCar, Shown>();
  const free = new Map<string, Body[]>();
  const plates = new Plates(PLATES.most);
  /** Where the picture was taken from the last time. The mirrors look from nearly the same place. */
  const eye = new THREE.Vector3();
  plates.mesh.onBeforeRender = (_renderer, _scene, camera) => void eye.setFromMatrixPosition(camera.matrixWorld);
  scene.add(plates.mesh);

  const build = (model: TrafficCar['model'], isTaxi: boolean, n: number): Body => {
    if (isSpecial(model)) return buildSpecial(model, models, n);
    const body = buildBody(models[model], TAXI_PAINT);
    if (isTaxi) body.group.add(taxiSign(model));
    return body;
  };
  const bodyFor = (car: TrafficCar) => {
    let known = shown.get(car);
    if (known) return known;
    const { seed, paint, dirt, isTaxi } = lookOf(car);
    const variant = car.model === 'cyclist' ? seed % CYCLISTS : 0;
    const key = `${car.model} ${isTaxi} ${variant}`;
    let body = free.get(key)?.pop();
    if (!body) {
      scene.add((body = build(car.model, isTaxi, variant)).group);
      restWhileHidden(body.group);
    }
    body.paint?.(paint, dirt);
    // Bicycles and trams have no plates.
    known = { body, key, rolled: 0, plate: car.model === 'cyclist' || car.model === 'tram' ? null : plateOf(seed) };
    shown.set(car, known);
    return known;
  };
  /** Bodies of cars that are gone wait for the next one. */
  const release = (cars: readonly TrafficCar[]) => {
    if (shown.size <= cars.length && cars.every((c) => shown.has(c))) return;
    const here = new Set(cars);
    for (const [car, { body, key }] of shown) {
      if (here.has(car)) continue;
      body.group.visible = false;
      body.damage?.();
      free.set(key, [...(free.get(key) ?? []), body]);
      shown.delete(car);
    }
  };
  /** Builds one vehicle of each special kind and a taxi, so that the graphics card knows their materials before the drive. */
  const warm = () => {
    const all = [...(Object.keys(SPECIAL_MODELS) as SpecialModel[]).map((model) => build(model, false, 0).group), build('sedan', true, 0).group];
    scene.add(...all);
    return () => scene.remove(...all);
  };
  /** Shows the cars where they were `behind` seconds ago, at the same moment as the car of the player. Somebody else draws the `star`. */
  const show = (cars: readonly TrafficCar[], time: number, dt: number, behind = 0, star: TrafficCar | null = null, damage?: Damage) => {
    release(cars);
    plates.begin();
    for (const car of cars) {
      const known = bodyFor(car);
      const { group, update } = known.body;
      const dents = damage?.get(car);
      known.body.damage?.(dents);
      const { x, z, heading } = car.ahead(-car.speed * behind);
      group.visible = car !== star;
      const { up, pitch } = car.isOnRails ? FLAT : standAt({ x, z, heading }, car.size.length * 0.6);
      group.position.set(x, up, z);
      group.rotation.set(pitch, -heading, 0, 'YXZ');
      if (car.isOnRails) known.body.bend?.({ x, z, heading }, car.partsAt(-car.speed * behind));
      known.rolled += car.speed * dt;
      if (known.plate && car !== star && Math.hypot(x - eye.x, z - eye.z) < PLATES.far) plates.put(known.plate, car.model, { x, z, heading, up }, known.body.damage && dents, eye);
      // Each car blinks at its own moment.
      const blink = (time + (lookOf(car).seed % 100) / 100) % BLINK_PERIOD < BLINK_PERIOD / 2;
      update(car.steer, known.rolled, { braking: car.braking, signal: car.signal, blink, head: LIVE.lamps.value > 0, hazard: car.hasHazardLights || car.boardsFromRoad, doors: car.visit?.open, sign: car.service ? `${car.service.name}  ${car.service.to}` : undefined });
    }
    plates.end();
  };
  return Object.assign(show, { warm });
}
