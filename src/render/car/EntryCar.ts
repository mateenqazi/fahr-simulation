import * as THREE from 'three/webgpu';
import { positionLocal } from 'three/tsl';
import { matt } from '../materials';
import type { CarLevel } from '../models/carModel';
import { buildBody } from './body';
import { pad, pipe } from './cockpit/Cabin';
import { CAR_DETAILS, carPaint } from './materials';
import { PAINT, PLATE_TEXT } from './index';

// Local to the five-door hatchback. Keep the mirror, glass, handle and door card together.
const HINGE = new THREE.Vector3(-0.854, 0, -0.721);
const { x, y, z } = positionLocal;
const door = x.lessThan(-0.632).and(z.greaterThan(-0.721)).and(z.lessThan(0.495))
  .and(y.greaterThan(0.294)).and(y.lessThan(1.364))
  .and(z.greaterThan(y.sub(1).mul(1.42).sub(0.57)).or(x.lessThan(-0.8)));

/** Separate the two sides of the same cut without modifying the shared traffic meshes. */
export function buildEntryCar(level: CarLevel) {
  const hinge = new THREE.Group(), moving = new THREE.Group();
  hinge.position.copy(HINGE);
  moving.position.copy(HINGE).negate();
  hinge.add(moving);
  const car = buildBody([level], PAINT, false, (part, mesh) => {
    if (part !== 'paint' && part !== 'glass' && part !== 'details') return;
    const material = part === 'glass'
      ? new THREE.MeshStandardNodeMaterial({ color: '#7894a7', transparent: true, opacity: 0.27, roughness: 0.15, depthWrite: false })
      : part === 'paint' ? carPaint(PAINT, level.shade) : CAR_DETAILS.clone();
    const panel = material.clone();
    material.maskNode = door.not();
    panel.maskNode = door;
    material.side = panel.side = THREE.DoubleSide;
    mesh.material = material;
    const leaf = new THREE.Mesh(mesh.geometry, panel);
    leaf.castShadow = mesh.castShadow = part !== 'glass';
    leaf.receiveShadow = mesh.receiveShadow;
    moving.add(leaf);
  }, PLATE_TEXT);
  car.group.add(hinge);
  // Reveal the sill, jambs and inner trim when the door swings out.
  const lining = matt('#19222a'), seal = matt('#080f14'), metal = matt('#697984');
  function block(parent: THREE.Group, material: THREE.Material, size: [number, number, number], at: [number, number, number]) {
    const mesh = new THREE.Mesh(pad(...size, 0.012), material);
    mesh.position.set(...at);
    mesh.receiveShadow = true;
    parent.add(mesh);
  }
  block(car.group, seal, [0.147, 0.056, 1.211], [-0.77, 0.30, -0.11]);
  block(car.group, metal, [0.065, 0.008, 0.73], [-0.792, 0.323, -0.063]);
  block(car.group, lining, [0.136, 0.661, 0.046], [-0.768, 0.633, 0.514]);
  block(car.group, lining, [0.125, 0.631, 0.061], [-0.766, 0.62, -0.747]);
  block(moving, lining, [0.135, 0.618, 1.188], [-0.778, 0.627, -0.111]);
  block(moving, seal, [0.069, 0.04, 1.072], [-0.748, 0.942, -0.085]);
  block(moving, lining, [0.09, 0.086, 0.66], [-0.684, 0.693, -0.066]);
  block(moving, metal, [0.027, 0.024, 0.181], [-0.664, 0.81, -0.193]);
  block(moving, metal, [0.033, 0.026, 0.157], [-0.89, 0.892, 0.227]);
  // The door's trailing edge and the roof seal give the thin outer skin depth.
  block(moving, seal, [0.135, 0.602, 0.033], [-0.786, 0.624, 0.472]);
  car.group.add(new THREE.Mesh(pipe([
    [-0.656, 0.986, -0.568], [-0.623, 1.19, -0.309], [-0.609, 1.353, -0.061],
    [-0.614, 1.377, 0.187], [-0.628, 1.374, 0.515],
  ], 0.023, 36), lining));
  const handle = (point: THREE.Vector3) => point.sub(HINGE).applyQuaternion(hinge.quaternion).add(HINGE);
  return {
    group: car.group,
    pose(open: number) {
      hinge.rotation.y = -1.02 * open;
      return {
        outside: handle(new THREE.Vector3(-0.94, 0.958, 0.24)),
        inside: handle(new THREE.Vector3(-0.606, 0.807, -0.274)),
      };
    },
  };
}
