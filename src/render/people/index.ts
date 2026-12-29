import * as THREE from 'three/webgpu';
import type { Walker } from '../../core/pedestrians';
import { PAVEMENT_TOP } from '../../core/town';
import type { PersonModel } from '../models/personModel';
import { Person } from './Person';

/** Farther away than this, in metres, nobody can see a person. */
const VISIBLE = 150;
/** Closer than this, a person is in the picture also beside the driver. */
const CLOSE = 12;

/** Draws the people. The figures stay and are used again when others come. */
/** `groundAt` gives the height of road or pavement at a place. */
export function buildPedestrians(scene: THREE.Scene, models: PersonModel[], groundAt: (p: Walker) => number = (p) => (p.isOnRoad ? 0 : PAVEMENT_TOP)) {
  const persons: Person[] = [];
  const free: Person[] = [];
  /** Everybody keeps the same clothes, although others come and go. */
  const known = new Map<Walker, Person>();
  const make = () => {
    const person = new Person(persons.length, models[persons.length % models.length]);
    persons.push(person);
    return person;
  };
  return {
    /** Without a camera, everybody is there, for preparing the materials. `ahead` is where the camera looks. */
    update(people: readonly Walker[], dt: number, camera: THREE.Vector3 | null, behind = 0, ahead?: THREE.Vector3) {
      const here = new Set<Walker>();
      for (const p of people) {
        const metres = camera ? Math.hypot(p.x - camera.x, p.z - camera.z) : 0;
        if (metres < VISIBLE) here.add(p);
      }
      for (const [p, person] of known) if (!here.has(p)) {
        // A figure has many parts. Those that nobody sees are not even in the scene.
        person.group.removeFromParent();
        known.delete(p);
        free.push(person);
      }
      for (const p of here) {
        let person = known.get(p);
        if (!person) known.set(p, (person = free.shift() ?? make()));
        if (!person.group.parent) scene.add(person.group);
        const isInView = !camera || !ahead || Math.hypot(p.x - camera.x, p.z - camera.z) < CLOSE || (p.x - camera.x) * ahead.x + (p.z - camera.z) * ahead.z > 0;
        person.move(p, dt, camera ?? person.group.position, groundAt(p), behind, isInView);
      }
    },
    showAll() {
      persons.forEach((p) => p.showAll());
    },
  };
}
