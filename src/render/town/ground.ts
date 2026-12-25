import * as THREE from 'three/webgpu';
import { attribute, float, smoothstep } from 'three/tsl';
import { CORNER, facesOf, HALF_ROAD, outline, turnBetween, type Face, type Road, type Town } from '../../core/town';
import { merged } from '../geometry';
import { groundMaterial } from '../surfaces/groundMaterial';
import { surface } from '../surfaces/library';

/** The land around the town goes on for so many metres. */
const FAR = 500;
/** Width of the kerb and of kerb and pavement together */
const KERB = 0.2;
const PAVEMENT = 3.5;

/** A line around the land between roads: metres from the centre of the roads, and radius of the corners */
interface Edge {
  offset: number;
  radius: number;
}

/** Flat land from one edge to the next one, which is farther away from the roads, or without a next one all the rest. */
function slab(face: Face, { middle, size }: Town, edge: Edge, next: Edge | null, top: number) {
  const line = ({ offset, radius }: Edge) => outline(face, offset, radius).map((p) => new THREE.Vector2(p.x, p.z));
  const far = size / 2 + FAR;
  const world = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, z]) => new THREE.Vector2(middle.x + x * far, middle.z + z * far));
  const inner = next && line(next);
  // Around the town, the lines farther away from the roads are the longer ones.
  const [border, hole] = face.isOutside ? [inner ?? world, line(edge)] : [line(edge), inner];
  const shape = new THREE.Shape(border);
  if (hole) shape.holes.push(new THREE.Path(hole));
  return new THREE.ExtrudeGeometry(shape, { depth: top, bevelEnabled: false }).rotateX(Math.PI / 2).translate(0, top, 0);
}

/** A band on a whole road. `side` tells the material how far a point is from the centre line. */
function band({ path, links, oneway }: Road) {
  // Where no road goes on behind the junction, the tracks go on to the kerb.
  const beyond = links.map(({ arrival, to }) => (to.arms.some((arm) => turnBetween(arrival.heading, arm.heading) === 'straight') ? 0 : HALF_ROAD));
  const pieces = path.points.length === 2 ? 1 : Math.ceil(path.length / 3);
  const [start, end] = [-beyond[1], path.length + beyond[0]];
  const position: number[] = [];
  const side: number[] = [];
  const lane: number[] = [];
  const index: number[] = [];
  for (let k = 0; k <= pieces; k++) {
    for (const right of [-HALF_ROAD, HALF_ROAD]) {
      const p = path.beside(start + ((end - start) * k) / pieces, right);
      position.push(p.x, 0.003, p.z);
      side.push(right);
      lane.push(oneway ? 0 : HALF_ROAD / 2);
    }
    if (k) index.push(2 * k - 2, 2 * k, 2 * k - 1, 2 * k - 1, 2 * k, 2 * k + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('side', new THREE.Float32BufferAttribute(side, 1));
  g.setAttribute('lane', new THREE.Float32BufferAttribute(lane, 1));
  return g.setIndex(index);
}

/** Darker tracks where the wheels of the cars roll */
function trackMaterial() {
  const material = new THREE.MeshBasicNodeMaterial({
    color: '#000000', transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
  });
  const fromCentre = attribute<'float'>('side', 'float').abs();
  const wheel = fromCentre.sub(attribute<'float'>('lane', 'float')).abs().sub(0.75).abs();
  // From the edge of the track to its middle
  const track = float(1).sub(smoothstep(0.05, 0.55, wheel)).mul(float(1).sub(smoothstep(3.6, 4, fromCentre)));
  material.opacityNode = track.mul(0.17);
  return material;
}

/** The road surface, the blocks with their pavements, and the land around the town. */
export function addGround(scene: THREE.Scene, town: Town) {
  const { network, middle, size } = town;
  const road = new THREE.Mesh(
    new THREE.PlaneGeometry(size + 20, size + 20).rotateX(-Math.PI / 2).translate(middle.x, 0, middle.z),
    groundMaterial(surface('asphalt'), { puddles: 1 }),
  );
  road.receiveShadow = true;
  const tracks = merged(network.roads.map(band), trackMaterial(), false);
  tracks.receiveShadow = false;
  // Below all other things that lie on the road
  tracks.renderOrder = -1;
  scene.add(road, tracks);

  const faces = facesOf(network);
  const kerb = { offset: HALF_ROAD, radius: CORNER };
  const paving = { offset: HALF_ROAD + KERB, radius: CORNER - KERB };
  const lawn = { offset: HALF_ROAD + PAVEMENT, radius: 0 };
  // The layers lie side by side: one above the other, they would flicker from far away.
  const layer = (edge: Edge, next: Edge | null, top: number, material: THREE.Material) =>
    scene.add(merged(faces.map((face) => slab(face, town, edge, next, top)), material, false));
  layer(kerb, paving, 0.12, groundMaterial(surface('plaster'), { tint: '#b4b1aa', puddles: 0.2 }));
  layer(paving, lawn, 0.125, groundMaterial(surface('paving'), { puddles: 0.6 }));
  layer(lawn, null, 0.14, groundMaterial(surface('grass')));
}
