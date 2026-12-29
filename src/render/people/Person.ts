import * as THREE from 'three/webgpu';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import type { Walker } from '../../core/pedestrians';
import { restWhileHidden } from '../matrices';
import type { PersonModel } from '../models/personModel';
import { dress, OUTFITS } from './clothes';

/** From these distances in metres, a simpler figure is enough. */
const DISTANCES = [0, 11, 32];

interface Figure {
  root: THREE.Object3D;
  mixer: THREE.AnimationMixer;
  walk: THREE.AnimationAction;
  idle: THREE.AnimationAction;
  joints: { bone: THREE.Object3D; angle: number; saved: THREE.Quaternion }[];
  bent: boolean;
  arms: { joint: THREE.Object3D; end: THREE.Object3D; clearance: number }[];
}

/** Local flexion in radians on the shared pedestrian rig. The legs fold asymmetrically onto one side. */
const FLEX = {
  thigh_L: 0.62, calf_L: -1.02, thigh_R: 0.32, calf_R: -0.65,
  spine: 0.24, neck: 0.14, shoulder_L: 0, shoulder_R: 0, upperarm_L: 0.48, upperarm_R: 0.65, forearm_L: 0.92, forearm_R: 1.12,
};

/** Rotate the arm towards the surface without stretching the bone or letting the elbow or hand sink. */
function supportArm({ joint, end, clearance }: Figure['arms'][number], ground: number) {
  const point = end.getWorldPosition(new THREE.Vector3());
  if (point.y >= ground + clearance) return;
  const start = joint.getWorldPosition(new THREE.Vector3());
  const from = point.sub(start);
  const length = from.length();
  const height = Math.min(length, ground + clearance - start.y);
  const to = new THREE.Vector3(from.x, 0, from.z).setLength(Math.sqrt(Math.max(0, length ** 2 - height ** 2)));
  to.y = height;
  const local = joint.parent!.getWorldQuaternion(new THREE.Quaternion()).invert();
  const lift = new THREE.Quaternion().setFromUnitVectors(from.normalize().applyQuaternion(local), to.normalize().applyQuaternion(local));
  joint.quaternion.premultiply(lift);
}

/** Metres around the middle of the body that every step and every fall stays inside, for the largest person */
const REACH = { middle: new THREE.Vector3(0, 0.95, 0), radius: 1.6 };

/** One person with a figure for each level of detail; only one of them is shown and moved. */
export class Person {
  readonly group = new THREE.Group();
  private readonly figures: Figure[];
  /** 0 stands, 1 walks */
  private moving = 0;
  private turn = 0;
  private time: number;

  constructor(n: number, private readonly model: PersonModel) {
    const outfit = OUTFITS[n % OUTFITS.length];
    this.group.scale.setScalar(0.95 + ((n * 37) % 11) / 110);
    this.time = n * 1.7;
    this.figures = model.levels.map(({ scene, animations }) => {
      const root = clone(scene);
      root.updateMatrixWorld(true);
      root.traverse((o) => {
        if (!(o instanceof THREE.SkinnedMesh)) return;
        o.material = dress(o.material as THREE.MeshStandardMaterial, o.geometry, outfit);
        o.castShadow = o.receiveShadow = true;
        // The box in the file belongs to a person who stands still, so a wider ball around every pose decides who is in the picture.
        o.boundingSphere = new THREE.Sphere(REACH.middle.clone(), REACH.radius).applyMatrix4(o.matrixWorld.clone().invert());
      });
      // The files look to +z, the game to -z.
      root.rotation.y = Math.PI;
      // Two of the three figures are always hidden, and each has more than fifty bones.
      restWhileHidden(root);
      this.group.add(root);
      const mixer = new THREE.AnimationMixer(root);
      const play = (name: string) => mixer.clipAction(THREE.AnimationClip.findByName(animations, name)!).play();
      const joints = Object.entries(FLEX).flatMap(([name, angle]) => {
        const bone = root.getObjectByName(name);
        return bone ? [{ bone, angle, saved: new THREE.Quaternion() }] : [];
      });
      const arms = ['L', 'R'].flatMap(side => {
        const shoulder = root.getObjectByName('shoulder_' + side);
        const upper = root.getObjectByName('upperarm_' + side);
        const elbow = root.getObjectByName('forearm_' + side);
        const wrist = root.getObjectByName('hand_' + side);
        if (!shoulder || !upper || !elbow || !wrist) return [];
        return [
          { joint: shoulder, end: upper, clearance: 0.09 },
          { joint: upper, end: elbow, clearance: 0.075 },
          { joint: elbow, end: wrist, clearance: 0.085 },
        ];
      });
      return { root, mixer, joints, arms, bent: false, walk: play('walk'), idle: play('idle') };
    });
  }

  /** Shows the person where they were `behind` seconds ago, at the same moment as the cars. */
  move(p: Walker, dt: number, camera: THREE.Vector3, behind = 0, isInView = true) {
    const ease = Math.min(1, dt * 7);
    if (!p.fall) this.time += dt;
    this.moving += ((p.walking ? 1 : 0) - this.moving) * ease;
    // Turns the shorter way round.
    this.turn += Math.atan2(Math.sin(-p.heading - this.turn), Math.cos(-p.heading - this.turn)) * ease;
    const back = p.walking ? p.pace * behind : 0;
    const ground = p.isOnRoad ? 0 : 0.125;
    this.group.position.set(p.x - Math.sin(p.heading) * back, ground, p.z + Math.cos(p.heading) * back);
    this.group.rotation.set(0, this.turn, 0);
    const bend = p.fall ? Math.sin(p.fall.angle) : 0;
    if (p.fall) {
      const { direction, angle } = p.fall;
      // Turn onto the nearer shoulder as the body meets the ground.
      const yaw = Math.atan2(-direction.z, direction.x) - this.turn;
      this.group.rotation.y += 0.5 * Math.atan2(Math.sin(2 * yaw), Math.cos(2 * yaw)) * bend;
      this.group.rotateOnWorldAxis(new THREE.Vector3(direction.z, 0, -direction.x), angle);
      this.group.position.y += 0.205 * this.group.scale.y * bend;
    }

    const far = camera.distanceTo(this.group.position);
    const shown = DISTANCES.filter((d) => far >= d).length - 1;
    this.figures.forEach((f, n) => (f.root.visible = n === shown));
    // Behind the driver, only the mirrors see somebody: there nobody notices the legs.
    if (!isInView && !p.fall) return;
    const figure = this.figures[shown];
    const { mixer, walk, idle, joints } = figure;
    // Restore the sampled pose before mixing, even if this figure was reused for a different walker.
    if (figure.bent) for (const { bone, saved } of joints) bone.quaternion.copy(saved);
    // The legs follow the way, not the clock, so the feet do not slide.
    walk.time = ((p.walked / this.model.stride) % 1) * walk.getClip().duration;
    idle.time = this.time % idle.getClip().duration;
    walk.setEffectiveWeight(this.moving);
    idle.setEffectiveWeight(1 - this.moving);
    mixer.update(0);
    figure.bent = bend > 0;
    if (figure.bent) for (const { bone, angle, saved } of joints) {
      saved.copy(bone.quaternion);
      bone.rotateX(bend * angle);
    }
    if (bend > 0.75) for (const arm of figure.arms) supportArm(arm, ground);
  }

  /** All figures at the same time, only for preparing the materials. */
  showAll() {
    this.figures.forEach((f) => (f.root.visible = true));
  }
}
