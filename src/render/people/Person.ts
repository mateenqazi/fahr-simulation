import * as THREE from 'three/webgpu';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { WALK, type Pedestrian } from '../../core/pedestrians';
import type { PersonModel } from '../models/personModel';
import { dress, OUTFITS } from './clothes';

/** From these distances in metres, a simpler figure is enough. */
const DISTANCES = [0, 11, 32];

interface Figure {
  root: THREE.Object3D;
  mixer: THREE.AnimationMixer;
  walk: THREE.AnimationAction;
  idle: THREE.AnimationAction;
}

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
      root.traverse((o) => {
        if (!(o instanceof THREE.SkinnedMesh)) return;
        o.material = dress(o.material as THREE.MeshStandardMaterial, o.geometry, outfit);
        o.castShadow = o.receiveShadow = true;
        // The box in the file belongs to a person who stands still.
        o.frustumCulled = false;
      });
      // The files look to +z, the game to -z.
      root.rotation.y = Math.PI;
      this.group.add(root);
      const mixer = new THREE.AnimationMixer(root);
      const play = (name: string) => mixer.clipAction(THREE.AnimationClip.findByName(animations, name)!).play();
      return { root, mixer, walk: play('walk'), idle: play('idle') };
    });
  }

  /** Shows the person where they were `behind` seconds ago, at the same moment as the cars. */
  move(p: Pedestrian, dt: number, camera: THREE.Vector3, behind = 0) {
    const ease = Math.min(1, dt * 7);
    this.time += dt;
    this.moving += ((p.walking ? 1 : 0) - this.moving) * ease;
    // Turns the shorter way round.
    this.turn += Math.atan2(Math.sin(-p.heading - this.turn), Math.cos(-p.heading - this.turn)) * ease;
    const back = p.walking ? WALK * behind : 0;
    this.group.position.set(p.x - Math.sin(p.heading) * back, p.isOnRoad ? 0 : 0.125, p.z + Math.cos(p.heading) * back);
    this.group.rotation.y = this.turn;

    const far = camera.distanceTo(this.group.position);
    const shown = DISTANCES.filter((d) => far >= d).length - 1;
    this.figures.forEach((f, n) => (f.root.visible = n === shown));
    const { mixer, walk, idle } = this.figures[shown];
    // The legs follow the way, not the clock, so the feet do not slide.
    walk.time = ((p.walked / this.model.stride) % 1) * walk.getClip().duration;
    idle.time = this.time % idle.getClip().duration;
    walk.setEffectiveWeight(this.moving);
    idle.setEffectiveWeight(1 - this.moving);
    mixer.update(0);
  }

  /** All figures at the same time, only for preparing the materials. */
  showAll() {
    this.figures.forEach((f) => (f.root.visible = true));
  }
}
