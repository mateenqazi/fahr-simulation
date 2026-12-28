import { panelDamage } from './dents';
import { WHEEL_RADIUS } from '../../core/car/powertrain';
import { CAR } from '../../core/car/geometry';
import type { Suspension } from '../Suspension';
import * as THREE from 'three/webgpu';
import { color, float, positionLocal, smoothstep } from 'three/tsl';
import { LIVE } from '../conditions';
import { LAYER } from '../layers';
import type { CarLevel, CarPart } from '../models/carModel';
import { platesFor } from './plates';
import { CAR_DETAILS, CAR_GLASS, carPaint, FAR_GLASS, lampMaterial, repaint } from './materials';

export interface CarLights {
  braking: boolean;
  /** -1 left, 0 none, 1 right */
  signal: number;
  /** Is the indicator lamp lit at this moment? */
  blink: boolean;
  /** Is the low beam on? */
  head: boolean;
  /** Is the main beam on, or does the driver flash it? */
  main?: boolean;
  /** Both sides blink */
  hazard?: boolean;
}

/** From these distances in metres, a simpler shape is enough; for cars with two and with three shapes. */
const DISTANCES: Record<number, number[]> = { 1: [0], 2: [0, 40], 3: [0, 20, 55] };


/** The light of the headlights on the road. Without fog: its colour would be added to the road as a pale rectangle. */
function beam(front: number) {
  const material = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
  const far = positionLocal.z.negate().div(20);
  const side = positionLocal.x.abs().div(far.mul(4.6).add(0.9));
  const shine = smoothstep(1, 0.1, side).mul(smoothstep(1, 0.1, far)).mul(smoothstep(0, 0.12, far));
  material.colorNode = color('#ffe9c4').mul(shine).mul(smoothstep(float(0.5), float(1), LIVE.lamps)).mul(0.2);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(12, 20, 1, 1).rotateX(-Math.PI / 2).translate(0, 0.04, -10), material);
  mesh.position.z = -front;
  mesh.layers.set(LAYER.night);
  mesh.renderOrder = 3;
  return mesh;
}

/** A car seen from outside. Forward is -z, right is +x. With `plate`, a hatchback carries its own one; others share one mesh. */
export function buildBody(levels: CarLevel[], paint: string, withBeam = true,
  fitPart?: (part: CarPart, mesh: THREE.Mesh<THREE.BufferGeometry, THREE.Material>) => void, plate?: string) {
  const group = new THREE.Group();
  const lod = new THREE.LOD();
  group.add(lod);
  const head = lampMaterial('#c9d0d4', '#fff2d8');
  const tail = lampMaterial('#5c0f0c', '#ff0a04');
  const amber = [0, 1].map(() => lampMaterial('#7a4a30', '#ff8a12'));
  const steering: THREE.Object3D[] = [];
  const rolling: THREE.Object3D[] = [];
  /** Everything above the wheels, for each shape */
  const panels: THREE.Mesh[] = [];
  const paints: THREE.MeshPhysicalNodeMaterial[] = [];
  const shells: THREE.Object3D[] = [];

  levels.forEach((level, n) => {
    const last = n === levels.length - 1;
    const coat = carPaint(paint, level.shade);
    paints.push(coat);
    const materials: Record<CarPart, THREE.Material> = {
      paint: coat, glass: last ? FAR_GLASS : CAR_GLASS, details: CAR_DETAILS,
      front: head.material, rear: tail.material, left: amber[0].material, right: amber[1].material,
    };
    const car = new THREE.Group();
    const shell = new THREE.Group();
    shells.push(shell);
    car.add(shell);
    for (const [part, geometry] of Object.entries(level.parts) as [CarPart, THREE.BufferGeometry][]) {
      const mesh = new THREE.Mesh(geometry, materials[part]);
      mesh.castShadow = part === 'paint' || part === 'glass';
      mesh.receiveShadow = part !== 'glass';
      fitPart?.(part, mesh);
      panels.push(mesh);
      shell.add(mesh);
    }
    if (plate && !n) {
      const plates = platesFor('hatchback', plate);
      panels.push(plates);
      shell.add(plates);
    }
    for (const { geometry, position, steers } of level.wheels) {
      const pivot = new THREE.Group();
      pivot.position.copy(position);
      const wheel = new THREE.Mesh(geometry, CAR_DETAILS);
      wheel.castShadow = wheel.receiveShadow = true;
      pivot.add(wheel);
      car.add(pivot);
      rolling.push(wheel);
      if (steers) steering.push(pivot);
    }
    lod.addLevel(car, DISTANCES[levels.length][n], 0.06);
  });
  if (withBeam) {
    const box = new THREE.Box3().setFromBufferAttribute(levels[0].parts.paint!.attributes.position as THREE.BufferAttribute);
    group.add(beam(-box.min.z));
  }

  return {
    group,
    damage: panelDamage(panels),
    /** The same body for another car */
    paint: (color: string, dirt = 0) => paints.forEach((p) => repaint(p, color, dirt)),
    /** Swings on the springs, in radians and metres; the wheels stay on the road. */
    lean(pitch: number, roll: number, bounce: number) {
      for (const shell of shells) {
        shell.rotation.set(pitch, 0, roll);
        shell.position.y = bounce;
      }
    },
    /** `rolled` is the way of the car in metres. */
    update(steer: number, rolled: number, { braking, signal, blink, head: on, main, hazard }: CarLights, suspension?: Suspension) {
      // Only the sprung body pitches and rolls. The tyres stay on the ground.
      if (suspension) this.lean(suspension.pitch, suspension.roll, suspension.bounce);
      for (const w of steering) {
        // Ackermann geometry puts both front wheels on concentric turning circles.
        const curvature = Math.tan(steer) / CAR.wheelbase;
        w.rotation.y = suspension ? -Math.atan2(CAR.wheelbase * curvature, 1 - w.position.x * curvature) : -steer;
      }
      rolling.forEach((w) => (w.rotation.x = -rolled / WHEEL_RADIUS));
      head.level.value = main ? 7 : on ? Math.max(1.5, LIVE.lamps.value * 5) : 0;
      tail.level.value = braking ? 1.6 : on ? 0.4 : 0;
      amber.forEach((a, k) => (a.level.value = blink && (hazard || signal === (k ? 1 : -1)) ? 2 : 0));
    },
  };
}
