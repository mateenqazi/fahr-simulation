import { forward } from '../../core/car';
import { angleBetween, type Point, type Pose } from '../../core/town';

/** A place in the air */
export interface Spot extends Point {
  y: number;
}

/** What the camera sees at one moment; `fov` is meant for a picture of 16:9. */
export interface Sight {
  eye: Spot;
  aim: Spot;
  fov: number;
  /** Where the car needs much room, it stands nearer to the middle of a wide picture: 0 in the middle, 1 beside the menu */
  aside?: number;
}

/** `street` has no star: it looks along a street over the traffic. */
export type ShotKind = 'chase' | 'kerb' | 'rise' | 'wheel' | 'lead' | 'pass' | 'street';

/** No camera of the film is higher than this in metres. */
export const HIGHEST = 11.5;

interface Ride {
  seconds: number;
  /** How fast the camera turns with the car: small numbers let it swing out in a bend. */
  follows: number;
  /** Metres to the right, up and ahead of the car, at the beginning and at the end */
  from: [number, number, number];
  to: [number, number, number];
  /** Where it looks, seen from the car */
  aim: [number, number, number];
  toAim?: [number, number, number];
  fov: [number, number];
  aside?: number;
}

/** Cameras that go along with the car */
export const RIDES: Record<Exclude<ShotKind, 'kerb' | 'street'>, Ride> = {
  chase: { seconds: 8, follows: 1.7, from: [-0.9, 1.7, -8.6], to: [0.5, 1.2, -6.4], aim: [0, 0.95, 2], fov: [36, 40] },
  rise: { seconds: 9, follows: 1.1, from: [-1, 2.2, -8.5], to: [-1.8, 9.5, -16], aim: [0, 1, 3], toAim: [0, 2.6, 14], fov: [40, 44] },
  // Low beside the rear wheel. There is just so much room between the car and the parked ones.
  wheel: { seconds: 6.5, follows: 7, from: [1.42, 0.4, -3.6], to: [1.5, 0.48, -2.5], aim: [0.8, 0.5, 1.2], fov: [44, 46] },
  // Over the roofs of the parked cars, from behind to the front
  pass: { seconds: 8, follows: 3.5, from: [-2.7, 2.15, -5.6], to: [-2.9, 2.05, 4.6], aim: [0, 0.75, -0.2], toAim: [0, 0.75, 0.3], fov: [50, 56], aside: 0.6 },
  lead: { seconds: 7, follows: 2.4, from: [1.5, 0.6, 8], to: [0.9, 0.85, 5.9], aim: [0, 0.72, 0.6], fov: [32, 36] },
};
export const KERB_SECONDS = 7;
export const STREET_SECONDS = 9;

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
/** Begins and ends softly, but never stands still in between */
const glide = (t: number) => mix(t, t * t * (3 - 2 * t), 0.6);

const beside = (p: Point, heading: number, [right, up, ahead]: readonly number[]): Spot => {
  const f = forward(heading);
  return { x: p.x + f.x * ahead - f.z * right, y: up, z: p.z + f.z * ahead + f.x * right };
};

/** One shot of the film: the way of the camera, seen from the car that it follows. */
export class Shot {
  time = 0;
  private heading: number;
  /** The way of the camera was planned for this time. When the shot ends earlier, the camera must not hurry. */
  private readonly planned: number;

  /** `spot` is the fixed place of the camera in the shots `kerb` and `street`; there, `pose` is the car or the direction of the street. */
  constructor(readonly kind: ShotKind, pose: Pose, public seconds: number, private readonly spot: Spot | null = null, private readonly goal: Spot | null = null) {
    this.heading = pose.heading;
    this.planned = seconds;
  }

  get share() {
    return Math.min(1, this.time / this.planned);
  }

  /** A copy at the same moment, to try out what comes */
  fork(pose: Pose) {
    return new Shot(this.kind, pose, this.seconds, this.spot, this.goal);
  }

  /** Goes on by `dt` seconds and looks at the car, which is now at `pose`. */
  move(dt: number, pose: Pose): Sight {
    this.time += dt;
    const { kind, spot, goal, time } = this;
    const t = glide(this.share);
    if (kind === 'street') {
      const eye = beside({ x: spot!.x, z: spot!.z }, pose.heading, [0, mix(spot!.y, spot!.y + 3.2, t), 3.5 * t]);
      return { eye, aim: goal!, fov: 40 };
    }
    if (kind === 'kerb') {
      const eye = { ...spot!, y: spot!.y + 0.12 * t };
      const far = Math.hypot(pose.x - eye.x, pose.z - eye.z);
      // A zoom lens keeps the car at almost the same size, and opens when it passes.
      const fov = Math.min(44, Math.max(13, (2 * Math.atan(2.5 / Math.max(1, far)) * 180) / Math.PI));
      return { eye, aim: { ...beside(pose, pose.heading, [0, 0.8, 0.3]), y: 0.8 + Math.sin(time * 1.3) * far * 0.0008 }, fov };
    }
    const ride = RIDES[kind];
    this.heading += angleBetween(this.heading, pose.heading) * (1 - Math.exp(-dt * ride.follows));
    const at = ride.from.map((v, k) => mix(v, ride.to[k], t));
    const look = ride.toAim ? ride.aim.map((v, k) => mix(v, ride.toAim![k], t)) : ride.aim;
    const eye = beside(pose, this.heading, at);
    // The camera car also feels the road a little.
    eye.y += (Math.sin(time * 5.1) * 0.5 + Math.sin(time * 8.7 + 1) * 0.3) * 0.006;
    return { eye, aim: beside(pose, mix(this.heading, this.heading + angleBetween(this.heading, pose.heading), 0.5), look), fov: mix(ride.fov[0], ride.fov[1], t), aside: ride.aside };
  }
}
