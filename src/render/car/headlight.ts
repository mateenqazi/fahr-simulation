import * as THREE from 'three/webgpu';
import { exp, float, Fn, normalWorld, positionWorld, renderGroup, smoothstep, uniform, vec3 } from 'three/tsl';
import { LIVE } from '../conditions';

/**
 * The light of our own headlights. Both lamps count as one in the middle. Directions are slopes seen from the lamp:
 * `side` is metres to the right and `up` metres upwards for each metre ahead. All strengths are estimated for the picture.
 */

/** Metres above the road, and in front of the middle of the car */
export const LAMP = { up: 0.7, ahead: 1.9 };
/**
 * The low beam ends 1 % below the lamp, so it meets the road after 70 m. To the right, the edge rises by 15 degrees as
 * in real asymmetric lamps, here up to 3.5 % above the lamp: the kerb and people there are seen earlier.
 */
const CUT = { up: -0.01, rise: 0.268, most: 0.045, above: 0.004, below: 0.01 };
/** Close to the car the lamp gives less, so that the road is not white there. */
const NEAR = { from: 0.02, power: 1.2 };
/** Above the edge there is only a little light, which still shows walls and people as shapes. */
const STRAY = 0.008;
const WIDE = { low: 0.5, main: 0.24, mainUp: 0.09 };
const MAIN = 1.5;
/** Strength, reach in metres, and how fast it gets weaker. Weaker than in nature near the car: a picture shows a smaller range of light than an eye. */
export const POWER = { strength: 75, reach: 115, decay: 0.5 };

const step = (from: number, to: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - from) / (to - from)));
  return t * t * (3 - 2 * t);
};
/** How strong the low beam is in a direction, 0 to 1. The same formula as `lowNode`, for tests and tables. */
export function lowBeam(side: number, up: number) {
  const edge = CUT.up + Math.min(CUT.most, Math.max(0, side * CUT.rise));
  const near = 1 / (1 + (Math.max(0, CUT.up - up) / NEAR.from) ** NEAR.power);
  return (step(edge + CUT.above, edge - CUT.below, up) * near * (1 - STRAY) + STRAY) * Math.exp(-((side / WIDE.low) ** 2));
}
export const mainBeam = (side: number, up: number) => MAIN * Math.exp(-((side / WIDE.main) ** 2) - (up / WIDE.mainUp) ** 2);

/** Where the lamps are and what is switched on; the light, the signs and the paint on the road read it. */
export const BEAM = {
  at: uniform(new THREE.Vector3()),
  /** East and south, one metre ahead */
  ahead: uniform(new THREE.Vector2(0, -1)),
  low: uniform(0),
  main: uniform(0),
};
// Written once for each picture and for all materials, like `LIVE`. Otherwise, things that never change keep an old place of the lamps.
for (const value of Object.values(BEAM)) value.setGroup(renderGroup);

/** The direction from the lamp to the present point */
function seen() {
  const way = positionWorld.sub(BEAM.at);
  const forward = way.x.mul(BEAM.ahead.x).add(way.z.mul(BEAM.ahead.y));
  const right = way.z.mul(BEAM.ahead.x).sub(way.x.mul(BEAM.ahead.y));
  const metres = forward.max(0.1);
  return { way, forward, side: right.div(metres), up: way.y.div(metres) };
}
const square = (x: THREE.Node<'float'>) => x.mul(x);

function lowNode({ side, up }: ReturnType<typeof seen>) {
  const edge = side.mul(CUT.rise).clamp(0, CUT.most).add(CUT.up);
  const near = float(1).div(float(CUT.up).sub(up).max(0).div(NEAR.from).pow(NEAR.power).add(1));
  const lit = float(1).sub(smoothstep(edge.sub(CUT.below), edge.add(CUT.above), up));
  return lit.mul(near).mul(1 - STRAY).add(STRAY).mul(exp(square(side.div(WIDE.low)).negate()));
}
const mainNode = ({ side, up }: ReturnType<typeof seen>) =>
  exp(square(side.div(WIDE.main)).add(square(up.div(WIDE.mainUp))).negate()).mul(MAIN);

/** The shape of the beam as a factor for the colour of the lamp. It needs no picture, so no material loses a place for one. */
export function beamNode() {
  const to = seen();
  return vec3(lowNode(to).mul(BEAM.low).add(mainNode(to).mul(BEAM.main)));
}

/** By day nobody sees the light that comes back; the lamps count from dusk on. */
const dark = () => LIVE.lamps.mul(LIVE.lamps).mul(LIVE.lamps);
/** Far away it gets weaker; very close, the light goes back to the lamp and passes below the eyes. */
const distance = (forward: THREE.Node<'float'>) => smoothstep(2, 14, forward).div(square(forward.div(55)).add(1));

/**
 * Signs send light back to where it comes from, so they shine only in our own beam. They hang above the edge of the low beam:
 * its stray light is enough for them. The strength is estimated.
 */
export function signGlow() {
  const to = seen();
  const facing = smoothstep(0.15, 0.7, normalWorld.dot(to.way.negate().normalize()));
  const lit = exp(square(to.side.div(0.45)).negate()).mul(0.6).mul(BEAM.low).add(mainNode(to).mul(0.7).mul(BEAM.main));
  return lit.mul(facing).mul(distance(to.forward)).mul(dark()).clamp(0, 0.95);
}

/** Lane paint has small glass beads. They work also at a flat angle, but less than a sign. */
export function paintGlow() {
  const to = seen();
  return lowNode(to).mul(BEAM.low).add(mainNode(to).mul(BEAM.main)).mul(distance(to.forward)).mul(dark()).mul(0.4).clamp(0, 0.5);
}

/** The lamp itself */
export function buildHeadlight() {
  const light = new THREE.SpotLight('#fff0d4', 0, POWER.reach, 0.8, 0.5, POWER.decay);
  light.position.set(0, LAMP.up, -LAMP.ahead);
  light.target.position.set(0, LAMP.up - 0.3, -LAMP.ahead - 14);
  // three.js calls this for the colour of the light at each point, and asks it for a key; its types do not know it yet.
  (light as unknown as { colorNode: () => THREE.Node }).colorNode = Fn(beamNode) as unknown as () => THREE.Node;
  return {
    light,
    /** `share` makes it weaker for a camera outside. */
    update(car: { x: number; z: number; heading: number }, low: boolean, main: boolean, share: number) {
      const [x, z] = [Math.sin(car.heading), -Math.cos(car.heading)];
      BEAM.at.value.set(car.x + x * LAMP.ahead, LAMP.up, car.z + z * LAMP.ahead);
      BEAM.ahead.value.set(x, z);
      BEAM.low.value = Number(low || main);
      BEAM.main.value = Number(main);
      light.intensity = low || main ? POWER.strength * share : 0;
    },
  };
}
