import type * as THREE from 'three/webgpu';
import type { Pedestrian } from '../../core/pedestrians';
import type { PersonModel } from '../models/personModel';
import { Person } from './Person';

/** Draws the people. The figures stay and are used again for the next drive. */
export function buildPedestrians(scene: THREE.Scene, models: PersonModel[]) {
  const persons: Person[] = [];
  return {
    update(people: readonly Pedestrian[], dt: number, camera: THREE.Vector3) {
      people.forEach((p, n) => {
        if (!persons[n]) {
          persons[n] = new Person(n, models[n % models.length]);
          scene.add(persons[n].group);
        }
        persons[n].move(p, dt, camera);
      });
      persons.forEach((person, n) => (person.group.visible = n < people.length));
    },
    showAll() {
      persons.forEach((p) => p.showAll());
    },
  };
}
