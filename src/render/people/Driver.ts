import * as THREE from 'three/webgpu';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import type { Suspension } from '../Suspension';
import { wheelGrip } from '../car/cockpit/WheelGrip';
import { ignitionAt } from '../car/cockpit/Ignition';
import { ease, type Entry } from '../../core/entry';
import type { PersonModel } from '../models/personModel';
import { dress } from './clothes';

const V = THREE.Vector3;
// Flexion of the three joints of each finger, from the index to the little finger.
const FLEX = [[0.61, 0.84, 0.64], [0.98, 1, 0.67], [1.08, 0.95, 0.67], [0.98, 0.85, 0.6]];
type Vec = THREE.Vector3;
type Key = [time: number, x: number, y: number, z: number];

/** Positions in car space. Equal consecutive positions keep a planted foot still. */
function track(t: number, ...keys: Key[]) {
  const pos = new V(...keys[0].slice(1));
  for (let i = 1; i < keys.length; i++) {
    const [end, x, y, z] = keys[i];
    pos.lerp(new V(x, y, z), ease(t, keys[i - 1][0], end));
    if (t <= end) break;
  }
  return pos;
}

const position = (bone: THREE.Object3D) => bone.getWorldPosition(new V());
const rotation = (bone: THREE.Object3D) => bone.getWorldQuaternion(new THREE.Quaternion());
function setRotation(bone: THREE.Object3D, q: THREE.Quaternion) {
  bone.quaternion.copy(rotation(bone.parent!).invert().multiply(q));
}

/** Bend a two-bone chain towards a knee/elbow guide without stretching the skeleton. */
function reach(end: THREE.Object3D, goal: Vec, pole: Vec) {
  const mid = end.parent!, top = mid.parent!;
  const a = position(top), b = position(mid), c = position(end);
  const upper = b.distanceTo(a), lower = c.distanceTo(b);
  const axis = goal.clone().sub(a);
  const distance = THREE.MathUtils.clamp(axis.length(), Math.abs(upper - lower) + 0.001, upper + lower - 0.001);
  axis.normalize();
  const along = (upper ** 2 + distance ** 2 - lower ** 2) / (2 * distance);
  const across = Math.sqrt(Math.max(0, upper ** 2 - along ** 2));
  pole.addScaledVector(axis, -pole.dot(axis)).normalize();
  const elbow = axis.clone().multiplyScalar(along).addScaledVector(pole, across);
  const aim = (from: Vec, to: Vec, joint: THREE.Object3D) =>
    new THREE.Quaternion().setFromUnitVectors(from.normalize(), to.normalize()).multiply(rotation(joint));
  const arm = aim(b.clone().sub(a), elbow.clone(), top);
  const forearm = aim(c.sub(b), axis.multiplyScalar(distance).sub(elbow), mid);
  setRotation(top, arm);
  setRotation(mid, forearm);
}

/** An independent skeleton. Pedestrians can keep using their walk clips during the shot. */
export function buildDriver(model: PersonModel) {
  const { scene, animations } = model.levels[0];
  const root = clone(scene);
  let body!: THREE.SkinnedMesh;
  root.traverse((o) => {
    if (!(o instanceof THREE.SkinnedMesh)) return;
    body = o;
    o.material = dress(o.material as THREE.MeshStandardMaterial, o.geometry, ['#ab6638', '#263344']);
    o.castShadow = o.receiveShadow = true;
    o.frustumCulled = false;
  });
  // First person sees both sleeves and hands. Reuse the same rig and vertex buffers.
  const full = body.geometry, arm = new THREE.BufferGeometry();
  for (const [name, attribute] of Object.entries(full.attributes)) arm.setAttribute(name, attribute);
  const armBones = new Set<number>();
  for (const name of ['upperarm_L', 'upperarm_R']) {
    root.getObjectByName(name)!.traverse((o) => {
      if (o instanceof THREE.Bone) armBones.add(body.skeleton.bones.indexOf(o));
    });
  }
  const index = full.index!.array, triangles: number[] = [];
  const onArm = (i: number) => armBones.has(full.attributes.skinIndex.getX(i));
  for (let i = 0; i < index.length; i += 3) {
    if (onArm(index[i]) && onArm(index[i + 1]) && onArm(index[i + 2])) triangles.push(index[i], index[i + 1], index[i + 2]);
  }
  arm.setIndex(triangles);
  const mixer = new THREE.AnimationMixer(root);
  mixer.clipAction(THREE.AnimationClip.findByName(animations, 'idle')!).play();
  mixer.update(0.1);
  const bone = (name: string) => root.getObjectByName(name)!;
  const hips = bone('hips'), spine = bone('spine'), neck = bone('neck'), head = bone('head');
  const hands = [bone('hand_L'), bone('hand_R')], feet = [bone('foot_L'), bone('foot_R')];
  const fingers = body.skeleton.bones.filter((b) => /^(index|middle|ring|pinky)_0[23]_/.test(b.name));
  const digits = ['L', 'R'].map((side) => ['index', 'middle', 'ring', 'pinky', 'thumb'].map((name) =>
    [1, 2, 3].map((n) => bone(name + '_0' + n + '_' + side))));
  const tip = bone('index_03_R'), pinky = bone('pinky_01_R');
  const base = [spine, neck, head, ...digits.flat(2), ...hands, ...hands.flatMap((h) => [h.parent!, h.parent!.parent!]),
    ...feet.flatMap((f) => [f, f.parent!, f.parent!.parent!])].map((joint) => ({ joint, q: joint.quaternion.clone() }));
  root.scale.setScalar(0.98);

  function reset(geometry: THREE.BufferGeometry) {
    body.geometry = geometry;
    for (const { joint, q } of base) joint.quaternion.copy(q);
  }

  function pose({ time: t }: Entry, handle: { outside: Vec; inside: Vec }) {
    reset(full);
    const turn = ease(t, 0.76, 2.45), sit = ease(t, 2.48, 3.82), tuck = ease(t, 3.57, 4.27);
    const pull = ease(t, 3.54, 4.18) - ease(t, 4.98, 5.29);
    const start = ease(t, 5.34, 5.91) - ease(t, 6.24, 6.97);
    const lean = 0.24 * (ease(t, 0.53, 1.28) - ease(t, 1.76, 2.37))
      + 0.92 * (ease(t, 2.28, 3.17) - ease(t, 3.38, 4.17)) + 0.45 * pull + 0.68 * start;
    const yaw = 2.02 + 1.02 * turn + 0.67 * sit - 0.57 * tuck;
    const pelvis = track(t, [0, -1.285, 0.916, 0.623], [1.22, -1.232, 0.89, 0.595],
      [1.91, -1.405, 0.89, 0.53], [2.54, -1.191, 0.874, 0.282], [3.05, -0.93, 0.74, 0.2],
      [3.72, -0.489, 0.595, 0.268], [4.17, -0.452, 0.577, 0.253], [4.56, -0.419, 0.585, 0.263],
      [5.08, -0.37, 0.577, 0.287]);
    root.rotation.y = yaw;
    root.position.copy(pelvis).sub(hips.position.clone().multiplyScalar(root.scale.x).applyQuaternion(root.quaternion));
    spine.rotation.x += lean + 0.014 * Math.sin(t * 3);
    spine.rotation.z -= 0.37 * pull;
    neck.rotation.x += 0.23 * (ease(t, 0.34, 0.82) - ease(t, 3.57, 4.24));
    head.rotation.y += 0.32 * (ease(t, 0.25, 1.16) - turn) + 0.36 * pull;
    root.updateWorldMatrix(true, true);

    const car = root.parent!;
    const world = (v: Vec) => car.localToWorld(v);
    const guide = (x: number, y: number, z: number) => new V(x, y, z).applyQuaternion(rotation(root));
    const local = (o: THREE.Object3D) => car.worldToLocal(position(o));
    const left = track(t, [0, -1.36, 0.081, 0.5], [1.17, -1.36, 0.081, 0.5],
      [1.53, -1.54, 0.157, 0.483], [1.88, -1.56, 0.081, 0.424], [2.17, -1.56, 0.081, 0.424],
      [2.47, -1.31, 0.16, 0.281], [2.78, -1.175, 0.081, 0.113], [3.38, -1.175, 0.081, 0.113],
      [3.84, -0.906, 0.477, -0.097], [4.22, -0.536, 0.36, -0.325]);
    const right = track(t, [0, -1.211, 0.081, 0.744], [1.74, -1.211, 0.081, 0.744],
      [2.16, -1.199, 0.146, 0.469], [2.43, -1.116, 0.081, 0.185],
      [2.85, -0.915, 0.48, -0.062], [3.28, -0.526, 0.397, -0.245], [3.76, -0.273, 0.358, -0.406]);
    [left, right].forEach((target, i) => {
      const ankle = rotation(feet[i]);
      reach(feet[i], world(target), guide(i ? -0.22 : 0.22, 0.7, 1));
      setRotation(feet[i], ankle);
    });

    const grip = ease(t, 0.49, 1.15) - ease(t, 1.85, 2.27);
    for (const finger of fingers) {
      const left = finger.name.endsWith('_L');
      const curl = left ? grip + pull : ease(t, 2.85, 3.68);
      finger.rotation.x -= curl * 0.89;
    }
    const doorHand = local(hands[0]).lerp(handle.outside, grip);
    doorHand.lerp(track(t, [2, -1.649, 0.918, 0.003], [2.72, -1.439, 0.887, -0.217],
      [3.46, -1.196, 0.849, -0.257], [4.1, -0.792, 0.868, -0.181]), ease(t, 1.86, 2.27));
    doorHand.lerp(handle.inside, pull).lerp(new V(-0.541, 0.959, -0.046), ease(t, 4.95, 5.36));
    const wheelHand = local(hands[1]).lerp(track(t, [2, -1.025, 0.943, 0.005],
      [2.75, -0.758, 0.963, -0.232], [3.64, -0.24, 0.967, -0.054], [4.91, -0.24, 0.967, -0.054],
      [5.35, -0.149, 0.827, -0.17]), ease(t, 1.85, 2.83));
    reach(hands[0], world(doorHand), guide(0.66, -1, -0.52));
    reach(hands[1], world(wheelHand), guide(-0.66, -1, -0.52));
  }

  /** Point the index at the actual moving face of the ignition switch. */
  function startEngine(entry: Entry, carRotation: THREE.Quaternion) {
    const hand = hands[1];
    const finger = tip.localToWorld(new V(0, 0.019, 0)).sub(position(hand));
    const offset = new V(0.042, -0.047, 0.155).setLength(finger.length());
    const contact = ignitionAt(entry.press).add(offset);
    const wrist = new V(-0.099, 0.506, 0.069).lerp(contact, ease(entry.time, 5.34, 5.91));
    const pointing = offset.negate().normalize().applyQuaternion(carRotation);
    const aim = new THREE.Quaternion().setFromUnitVectors(finger.normalize(), pointing);
    const across = position(pinky).sub(position(hand)).applyQuaternion(aim).projectOnPlane(pointing).normalize();
    const palm = new V(1, -0.5, 0).applyQuaternion(carRotation).projectOnPlane(pointing).normalize();
    const q = new THREE.Quaternion().setFromUnitVectors(across, palm).multiply(aim).multiply(rotation(hand));
    return { wrist: root.parent!.localToWorld(wrist), q };
  }

  // The knuckles have mirrored axes. Fold the fingers around the back of the rim
  // and oppose the thumb on the near side, easing the grip while sliding.
  function grasp(index: number, side: number, amount: number, release: number) {
    const curl = 1 - 0.23 * release;
    for (let i = 0; i < FLEX.length; i++) {
      const [base, mid, end] = digits[index][i];
      const [knuckle, middle, tip] = FLEX[i];
      const first = new THREE.Euler(-knuckle * curl, side * Math.PI / 2, 0, 'YXZ');
      base.quaternion.slerp(new THREE.Quaternion().setFromEuler(first), amount);
      mid.rotation.x = THREE.MathUtils.lerp(mid.rotation.x, -middle * curl, amount);
      end.rotation.x = THREE.MathUtils.lerp(end.rotation.x, -tip * curl, amount);
    }
    const thumb = digits[index][4];
    const oppose = new THREE.Euler(-0.19 * amount, 0, side * 0.78 * curl * amount);
    thumb[0].quaternion.premultiply(new THREE.Quaternion().setFromEuler(oppose));
    thumb[1].rotation.x += 0.33 * curl * amount;
    thumb[2].rotation.x += 0.56 * curl * amount;
  }

  function drive(wheel: THREE.Object3D, motion: Pick<Suspension, 'pitch' | 'roll' | 'bounce'>, entry?: Entry) {
    reset(arm);
    const transfer = entry ? ease(entry.time, 6.26, 7.21) : 1;
    const start = entry ? ease(entry.time, 5.34, 5.91) * (1 - transfer) : 0;
    root.rotation.y = Math.PI;
    root.position.set(-0.37, 0.492 + motion.bounce, 0.287)
      .sub(hips.position.clone().multiplyScalar(root.scale.x).applyQuaternion(root.quaternion));
    // The torso is sprung with the seat. The wrists are constrained to the steering column.
    spine.rotation.x += 0.26 + 0.42 * start - motion.pitch;
    spine.rotation.z -= motion.roll;
    const carRotation = rotation(root.parent!);
    const wheelRotation = rotation(wheel);
    const ignition = entry && transfer < 1 ? startEngine(entry, carRotation) : null;
    hands.forEach((hand, i) => {
      const side = i ? 1 : -1;
      const { point, tilt, release } = wheelGrip(wheel.rotation.z, side);
      const q = wheelRotation.clone().multiply(new THREE.Quaternion().setFromEuler(
        new THREE.Euler(-1.16, 0, tilt, 'ZXY'))).multiply(new THREE.Quaternion().setFromAxisAngle(
        new V(0, 0, 1), -side * 0.10));
      // Centre of the closed palm measured from the wrist of this rig, in metres.
      const centre = new V(-side * (0.032 + release * 0.004), 0.087, 0.008).applyQuaternion(q);
      const wrist = wheel.localToWorld(new V(point.x, point.y, 0)).sub(centre);
      if (i && ignition) {
        const arc = 4 * transfer * (1 - transfer);
        wrist.lerp(ignition.wrist, 1 - transfer).add(new V(0.057, 0.033, 0.086).applyQuaternion(carRotation).multiplyScalar(arc));
        q.slerp(ignition.q, 1 - transfer);
        for (const digit of digits[i].slice(1, 4)) {
          digit[1].rotation.x -= 0.89;
          digit[2].rotation.x -= 0.89;
        }
      }
      const guide = new V(side * 0.60, -1, 0.45).applyQuaternion(carRotation);
      reach(hand, wrist, guide);
      setRotation(hand, q);
      grasp(i, side, i ? ease(transfer, 0.45, 1) : 1, release);
    });
  }
  return { root, pose, drive, feet };
}
