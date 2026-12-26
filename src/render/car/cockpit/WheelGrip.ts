import * as THREE from 'three/webgpu';

// The leather mesh and the hands share the same flat-bottomed centreline.
const path = new THREE.Path();
path.moveTo(0, -0.12);
path.lineTo(0.067, -0.12);
path.bezierCurveTo(0.13, -0.12, 0.163, -0.049, 0.163, 0.016);
path.bezierCurveTo(0.163, 0.101, 0.104, 0.159, 0, 0.159);
path.bezierCurveTo(-0.104, 0.159, -0.163, 0.101, -0.163, 0.016);
path.bezierCurveTo(-0.163, -0.049, -0.13, -0.12, -0.067, -0.12);
path.closePath();

const sections = 160;
export const rimSections = Array.from({ length: sections + 1 }, (_, i) => {
  const p = path.getPoint(i / sections), t = path.getTangent(i / sections);
  // Sort bearings counterclockwise, beginning at the middle of the flat edge.
  const bearing = i === sections ? 2 * Math.PI : Math.atan2(p.x, -p.y) + (p.x < 0 ? 2 * Math.PI : 0);
  return { p, t, bearing };
});

/** Intersect a ray in wheel space with the actual strip of leather between two sections. */
function rimAt(angle: number) {
  const x = Math.cos(angle), y = Math.sin(angle);
  const bearing = THREE.MathUtils.euclideanModulo(angle + Math.PI / 2, 2 * Math.PI);
  let low = 0, high = sections;
  while (low + 1 < high) {
    const mid = (low + high) >> 1;
    if (rimSections[mid].bearing <= bearing) low = mid;
    else high = mid;
  }
  const a = rimSections[low], b = rimSections[high];
  const cross = (p: THREE.Vector2) => p.x * y - p.y * x;
  const fraction = cross(a.p) / (cross(a.p) - cross(b.p));
  const point = a.p.clone().lerp(b.p, fraction);
  const tangent = a.t.clone().lerp(b.t, fraction);
  return { point, tangent };
}

/** Push-pull steering. Each interval moves one grip around the leather while the other
 * stays fixed. Tying the strokes to angle makes them reversible on return to centre. */
export function wheelGrip(turn: number, side: -1 | 1) {
  const travel = Math.abs(turn);
  const descending = side * turn < 0;
  let shift = 0, release = 0;
  function feed(from: number, to: number, distance: number) {
    const u = THREE.MathUtils.clamp((travel - from) / (to - from), 0, 1);
    shift += distance * u * u * (3 - 2 * u);
    release += (4 * u * (1 - u)) ** 2;
  }
  // Start at nine and three. The lower hand feeds first, then alternate roughly 90° strokes.
  if (descending) {
    feed(0.36, 1.10, 1.85);
    feed(2.60, 4.10, 3.00);
    feed(5.60, 7.10, 3.00);
  } else {
    feed(1.10, 2.60, 3.35);
    feed(4.10, 5.60, 3.00);
    feed(7.10, 8.60, 3.00);
  }
  const bearing = (side === 1 ? 0 : Math.PI) + side * 0.075 - Math.sign(turn) * shift;
  const { point, tangent } = rimAt(bearing);
  const tilt = Math.atan2(-side * tangent.x, side * tangent.y);
  return { point, tilt, release };
}
