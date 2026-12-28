import { roughnessOf, stoneHeight, surfaceHeight, surfaceFeatures, surfaceUnder, swayOn } from '../town/roadSurface';
import { CAR, carPoint, forward, type CarState } from './geometry';
import type { Pedals } from './physics';
import { idle, transmission } from './powertrain';
import type { RoadSurface, Town } from '../town';

// Front-wheel-drive hatchback. Distances from the centre of mass to each axle.
const MASS = 1390, INERTIA = 2230, HEIGHT = 0.54, TRACK = 1.54;
const FRONT = 1.12, REAR = CAR.wheelbase - FRONT;
const GRAVITY = 9.81;
const clamp = (x: number, low = 0, high = 1) => Math.min(high, Math.max(low, x));

/** Body-frame speeds in m/s, yaw rate in rad/s, accelerations in m/s². */
export function atRest() {
  return {
    ...idle(), heights: [] as number[], jolt: 0, lateralSpeed: 0, yawRate: 0, longitudinal: 0, lateral: 0, brake: 0,
    frontLoad: REAR / CAR.wheelbase, slip: 0, roughness: 0, roadRoll: 0, roadPitch: 0,
    /** What the tyres roll on; undefined is asphalt */
    paving: undefined as RoadSurface | undefined, stones: 0,
  };
}
export type Motion = ReturnType<typeof atRest>;

/** Sample the tyre tracks separately. Asphalt is smooth; stones and slabs are only where the map knows them. */
function contact(car: CarState, town: Town) {
  const features = surfaceFeatures(town.network.locate(car).road, town);
  const heights: number[] = [];
  const below = surfaceUnder(car, town);
  const stones = roughnessOf(below);
  const outside = (ahead: number, side: number) => {
    const p = carPoint(car, ahead * CAR.wheelbase / 2, side * TRACK / 2);
    const off = !town.network.onRoad(p);
    heights.push(off ? 0.065 : stones ? surfaceHeight(p, features) + stoneHeight(p, stones) : surfaceHeight(p, features));
    return Number(off);
  };
  const fl = outside(1, -1), fr = outside(1, 1), rl = outside(-1, -1), rr = outside(-1, 1);
  const off = (fl + fr + rl + rr) / 4;
  const sway = stones ? swayOn(car, stones) : null;
  return {
    heights, stones, paving: below?.surface,
    front: (fl + fr) / 2, rear: (rl + rr) / 2,
    roughness: off,
    roadRoll: (fr + rr - fl - rl) * 0.022 + (sway?.roll ?? 0),
    roadPitch: (fl + fr - rl - rr) * 0.014 + (sway?.pitch ?? 0),
  };
}

/** A tyre can spend its grip on braking, traction or cornering. Smooth saturation avoids a sudden breakaway. */
function sideForce(angle: number, stiffness: number, capacity: number, longitudinal: number) {
  const remaining = Math.sqrt(Math.max(0, capacity ** 2 - longitudinal ** 2));
  return remaining < 1 ? 0 : remaining * Math.tanh(stiffness * angle / remaining);
}

/** Dynamic bicycle at road speeds. Blend to rolling geometry for parking, where slip angles are ill-defined. */
export function integrate(car: CarState, last: Motion, pedals: Pedals, dt: number, grip: number, town: Town, grade: number) {
  const v = car.speed, speed = Math.abs(v);
  // A physical wheel keeps its rack ratio. Keyboard travel is reduced at speed for fine corrections.
  const lock = pedals.isWheel ? 0.6 : Math.min(0.6, Math.atan(7.5 * CAR.wheelbase / (1 + v * v)));
  const rate = pedals.isWheel ? 2.4 : 0.95;
  car.steer += clamp(pedals.steer * lock - car.steer, -rate * dt, rate * dt);
  const surface = contact(car, town);
  const g = GRAVITY / Math.hypot(1, grade);
  const weight = MASS * g;
  const frontLoad = clamp((REAR - HEIGHT * last.longitudinal / g) / CAR.wheelbase, 0.28, 0.82);
  const mu = 0.9 * grip;
  const frontGrip = weight * frontLoad * mu * (1 - 0.36 * surface.front);
  const rearGrip = weight * (1 - frontLoad) * mu * (1 - 0.36 * surface.rear);

  const brake = pedals.brake;
  const throttle = car.handbrake ? 0 : pedals.throttle * clamp(1 - brake * 5);
  const motor = transmission(last, v, car.reverse, throttle, dt);
  const wanted = MASS * 10.6 * brake * (0.36 + 0.64 * brake);
  const frontDemand = wanted * frontLoad + motor.engineBrake;
  const rearDemand = wanted * (1 - frontLoad);
  const braking = brake > 0 && speed > 1.4 && (frontDemand > frontGrip || rearDemand > rearGrip);
  car.abs = braking ? ((car.abs ?? 0) + dt * 11) % 1 : undefined;
  const modulation = car.abs === undefined ? 1 : 0.91 + 0.05 * Math.sin(car.abs * Math.PI * 2);
  // Electronic brake distribution follows dynamic axle load. The parking brake acts on the rear only.
  const frontBrake = Math.min(frontGrip * modulation, frontDemand);
  const rearBrake = Math.min(rearGrip, Math.max(car.handbrake ? 5600 : 0, Math.min(rearGrip * modulation, rearDemand)));
  const pull = car.handbrake ? 0 : clamp(motor.force, -frontGrip, frontGrip) * clamp(1 - brake * 8);
  const steering = car.steer;
  const dynamic = clamp((v - 3) / 3);
  const frontSlip = steering - Math.atan2(last.lateralSpeed + FRONT * last.yawRate, Math.max(v, 3));
  const rearSlip = -Math.atan2(last.lateralSpeed - REAR * last.yawRate, Math.max(v, 3));
  const frontX = pull - Math.sign(v) * frontBrake;
  const frontY = sideForce(frontSlip, 81500, frontGrip, frontX);
  const rearY = sideForce(rearSlip, 85500, rearGrip, rearBrake);
  const sin = Math.sin(steering), cos = Math.cos(steering);
  const across = frontY * cos + frontX * sin;
  const lateral = (across + rearY) / MASS;
  const yawAcceleration = (FRONT * across - REAR * rearY) / INERTIA;
  const drag = 0.5 * 1.225 * 0.66 * v * v;
  const rolling = weight * (0.012 + 0.04 * surface.roughness + 0.006 * surface.stones);
  const drive = pull * cos - dynamic * frontY * sin - weight * grade;
  const free = v + dt * (drive / MASS + dynamic * last.yawRate * last.lateralSpeed);
  const resistance = (frontBrake * cos + rearBrake + rolling + drag) * dt / MASS;
  // Passive forces can hold or stop the vehicle, never reverse it.
  const next = Math.sign(free) * Math.max(0, Math.abs(free) - resistance);
  const rollingYaw = next * Math.tan(steering) / CAR.wheelbase;
  const yawRate = rollingYaw + dynamic * (last.yawRate + yawAcceleration * dt - rollingYaw);
  const lateralSpeed = REAR * rollingYaw + dynamic * (last.lateralSpeed + (lateral - v * last.yawRate) * dt - REAR * rollingYaw);
  const heading = car.heading + yawRate * dt / 2;
  const f = forward(heading);
  // Map poses describe the centre of the body, slightly behind the centre of mass.
  const side = lateralSpeed - (REAR - CAR.wheelbase / 2) * yawRate;
  car.x += dt * (f.x * next - f.z * side);
  car.z += dt * (f.z * next + f.x * side);
  car.heading += yawRate * dt;
  car.speed = next || 0;
  car.motion = {
    heights: surface.heights,
    // Preserve short tyre impulses between render frames, even at low frame rates.
    jolt: last.jolt * Math.exp(-dt * 22) + Math.min(1, speed / 8) *
      surface.heights.reduce((sum, h, i) => sum + Math.abs(h - (last.heights[i] ?? h)), 0),
    gear: motor.gear, rpm: motor.rpm, load: motor.load, shift: motor.shift, brake,
    yawRate, lateralSpeed, frontLoad,
    longitudinal: (next - v) / dt - dynamic * last.yawRate * last.lateralSpeed + grade * g,
    lateral: dynamic * lateral + (1 - dynamic) * next * rollingYaw,
    slip: dynamic * clamp((Math.max(Math.abs(frontSlip), Math.abs(rearSlip)) - 0.055) / 0.18),
    // The body trembles on stones much less than beside the road.
    roughness: Math.max(surface.roughness, 0.35 * surface.stones), paving: surface.paving, stones: surface.stones, roadPitch: surface.roadPitch, roadRoll: surface.roadRoll,
  };
}
