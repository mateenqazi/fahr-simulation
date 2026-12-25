import { readFileSync } from 'node:fs';
import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { beforeAll, describe, expect, it } from 'vitest';
import { entryAt, ENTRY_DURATION } from '../src/core/entry';
import { ignitionAt } from '../src/render/car/cockpit/Ignition';
import { wheelGrip } from '../src/render/car/cockpit/WheelGrip';
import { buildDriver } from '../src/render/people/Driver';

const V = THREE.Vector3;
const still = { pitch: 0, roll: 0, bounce: 0 };
const car = new THREE.Group(), column = new THREE.Group(), wheel = new THREE.Group();
let driver: ReturnType<typeof buildDriver>;
const joint = (name: string) => driver.root.getObjectByName(name)!;
const at = (name: string) => joint(name).getWorldPosition(new V());

beforeAll(async () => {
  // Use the production skeleton, weights and idle clip without decoding GPU textures.
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  loader.register(() => ({ name: 'untextured', loadMaterial: async () => new THREE.MeshStandardMaterial() }));
  const file = readFileSync('public/models/people/casual-walker-0.glb');
  const model = await loader.parseAsync(new Uint8Array(file).buffer, '');
  driver = buildDriver({ name: 'casual-walker', levels: [model], stride: 1 });
  car.add(driver.root, column);
  car.position.set(-315, 0, 170);
  car.rotation.y = 1.8;
  column.position.set(-0.37, 0.891, -0.312);
  column.rotation.x = -0.34;
  column.add(wheel);
});

describe('steering hands', () => {
  it('presses the switch, takes the wheel and holds the same pose when the intro ends or is skipped', () => {
    wheel.rotation.z = 0;
    const start = entryAt(6.08);
    driver.drive(wheel, still, start);
    const finger = joint('index_03_R').localToWorld(new V(0, 0.019, 0));
    expect(finger.distanceTo(car.localToWorld(ignitionAt(start.press)))).toBeLessThan(0.001);
    const left = at('hand_L');
    driver.drive(wheel, still, entryAt(ENTRY_DURATION));
    expect(at('hand_L').distanceTo(left)).toBeLessThan(0.001);
    const right = at('hand_R');
    driver.drive(wheel, still);
    expect(at('hand_R').distanceTo(right)).toBeLessThan(0.001);
    expect(car.worldToLocal(left).x).toBeLessThan(-0.52);
    expect(car.worldToLocal(right).x).toBeGreaterThan(-0.22);
  });

  it('keeps at least one firm grip and both palms on the leather through both locks', () => {
    const previous = [new V(), new V()];
    for (let step = -210; step <= 210; step++) {
      const turn = wheel.rotation.z = step / 50;
      driver.drive(wheel, { pitch: -0.055, roll: 0.04, bounce: 0.004 });
      const holds = ([-1, 1] as const).map((side, i) => {
        const { point, release } = wheelGrip(turn, side);
        const hand = joint(side === 1 ? 'hand_R' : 'hand_L');
        const target = wheel.localToWorld(new V(point.x, point.y, 0));
        const palm = hand.localToWorld(new V(-side * 0.032, 0.087, 0.008).divideScalar(driver.root.scale.x));
        expect(palm.distanceTo(target)).toBeLessThan(0.005);
        if (step > -210) expect(previous[i].distanceTo(palm)).toBeLessThan(0.013);
        previous[i].copy(palm);
        return release === 0;
      });
      expect(holds).toContain(true);
    }
  });

  it('lets the elbows absorb body motion while keeping the wrists fixed, even after a pause', () => {
    wheel.rotation.z = 0.27;
    driver.drive(wheel, still);
    const wrist = at('hand_R'), elbow = at('forearm_R');
    const braking = { pitch: -0.058, roll: 0.038, bounce: 0.004 };
    driver.drive(wheel, braking);
    const bent = at('forearm_R');
    expect(bent.distanceTo(elbow)).toBeGreaterThan(0.005);
    expect(at('hand_R').distanceTo(wrist)).toBeLessThan(0.001);
    driver.drive(wheel, braking);
    expect(at('forearm_R').distanceTo(bent)).toBeLessThan(0.00001);
  });
});
