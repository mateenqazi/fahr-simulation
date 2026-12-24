import * as THREE from 'three/webgpu';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import type { LoadModel } from './load';

const NAMES = ['casual-walker', 'hiker', 'dog-walker'] as const;
const LEVELS = 3;

export interface PersonModel {
  name: (typeof NAMES)[number];
  /** From fine to coarse */
  levels: GLTF[];
  /** Metres that one round of the walk animation covers */
  stride: number;
}

/** Finds out how fast the feet move backwards while they stand on the ground. */
function measureStride({ scene, animations }: GLTF) {
  const walk = THREE.AnimationClip.findByName(animations, 'walk');
  const feet: THREE.Object3D[] = [];
  scene.traverse((o) => {
    if (/^foot/i.test(o.name)) feet.push(o);
  });
  if (!walk || !feet.length) return 1.4;
  const mixer = new THREE.AnimationMixer(scene);
  mixer.clipAction(walk).play();
  const steps = 48;
  const at = new THREE.Vector3();
  const place = (k: number) => {
    mixer.setTime((k / steps) * walk.duration);
    scene.updateMatrixWorld(true);
    return feet[0].getWorldPosition(at).clone();
  };
  const track = Array.from({ length: steps + 1 }, (_, k) => place(k));
  const speeds = track.slice(1).map((p, k) => ({ height: p.y, back: track[k].z - p.z }));
  const standing = speeds.filter((s) => s.back > 0).sort((a, b) => a.height - b.height).slice(0, steps / 4);
  mixer.stopAllAction();
  mixer.uncacheRoot(scene);
  return (standing.reduce((sum, s) => sum + s.back, 0) / standing.length) * steps;
}

export async function loadPeople(load: LoadModel): Promise<PersonModel[]> {
  return Promise.all(
    NAMES.map(async (name) => {
      const files = Array.from({ length: LEVELS }, (_, n) => load(`people/${name}-${n}.glb`));
      const levels = await Promise.all(files);
      return { name, levels, stride: measureStride(levels[0]) };
    }),
  );
}
