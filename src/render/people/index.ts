import type * as THREE from 'three/webgpu';
import type { Pedestrian } from '../../core/pedestrians';
import type { PersonModel } from '../models/personModel';
import { Person } from './Person';

/** Farther away than this, in metres, nobody can see a person. */
const VISIBLE = 150;

/** Draws the people. The figures stay and are used again for the next drive. */
export function buildPedestrians(scene: THREE.Scene, models: PersonModel[]) {
  const persons: Person[] = [];
  return {
    /** Without a camera, everybody is there, for preparing the materials. */
    update(people: readonly Pedestrian[], dt: number, camera: THREE.Vector3 | null, behind = 0) {
      people.forEach((_, n) => (persons[n] ??= new Person(n, models[n % models.length])));
      persons.forEach((person, n) => {
        const p = people[n];
        const isNear = !!p && (!camera || Math.hypot(p.x - camera.x, p.z - camera.z) < VISIBLE);
        // A figure has many parts. Those that nobody sees are not even in the scene.
        if (!isNear) return person.group.removeFromParent();
        if (!person.group.parent) scene.add(person.group);
        person.move(p, dt, camera ?? person.group.position, behind);
      });
    },
    showAll() {
      persons.forEach((p) => p.showAll());
    },
  };
}
