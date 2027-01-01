import { GRAVITY, PHYSICS_HZ, VEHICLE } from '../simulationConfig';
import { PRACTICE_TOWN, type Town } from '../town';
import { gripOn, surfaceUnder } from '../town/roadSurface';
import { atRest, integrate } from './dynamics';
import { CAR, corners, forward, type CarState } from './geometry';

export interface Pedals {
  throttle: number;
  clutch?: number;
  analogClutch?: boolean;
  /** 1 is a full brake, harder than the tyres can hold */
  brake: number;
  /** -1 left to 1 right */
  steer: number;
  /** The wheel is a real one: its position counts, not how long a key is held. */
  isWheel?: boolean;
  simulation?: boolean;
}

/** What the brakes can do and what dry tyres can hold, in m/s² */
const BRAKES = 9.5;
const TYRES = 8.3;
/** The front wheels alone drive the car, so they slip earlier. */
const TRACTION = 4.4;
/** The parking brake works on the rear wheels only. It is a little stronger than the engine. */
const HANDBRAKE = 4.6;
/** Below this speed in m/s, wheels may lock: the car stands at once. */
const ABS_FROM = 1.5;
/** ABS lets the wheels roll again this many times per second, which costs a little braking. */
const ABS_PULSES = 9;

/** Largest steering angle at this speed. Fast cars cannot turn sharply. */
export const maxSteer = (speed: number) => Math.min(0.6, Math.atan((CAR.wheelbase * 5) / Math.max(1, speed * speed)));

const approach = (value: number, target: number, step: number) =>
  value < target ? Math.min(target, value + step) : Math.max(target, value - step);

/** How strongly the car really brakes. ABS works when the driver wants more than the tyres can hold. */
function braking(car: CarState, pedal: number, grip: number, dt: number) {
  const wanted = pedal * BRAKES;
  const possible = TYRES * grip;
  const abs = wanted > possible && Math.abs(car.speed) > ABS_FROM;
  car.abs = abs ? ((car.abs ?? 0) + dt * ABS_PULSES) % 1 || 1 : undefined;
  if (car.abs === undefined) return Math.min(wanted, possible);
  return possible * (car.abs < 0.7 ? 1 : 0.82);
}

const rollingResistance = (speed: number) => VEHICLE.easyRollingResistance + VEHICLE.easyDrag * speed * speed;
const acceleration = (throttle: number, speed: number, top: number, grip: number) =>
  Math.min(throttle * VEHICLE.easyAcceleration * Math.max(0, 1 - speed / top), TRACTION * grip);

/** On a hill, the car also rolls against its gear when nobody holds it. */
function speedOnHill(car: CarState, throttle: number, brake: number, grade: number, grip: number, dt: number) {
  const sign = car.reverse ? -1 : 1;
  const top = car.reverse ? VEHICLE.reverseSpeed : VEHICLE.easyForwardSpeed;
  const drive = sign * acceleration(throttle, Math.max(0, car.speed * sign), top, grip);
  const v = car.speed + (drive - GRAVITY * grade) * dt;
  // Brakes and friction can only stop the car, not push it.
  const hold = (brake + rollingResistance(v)) * dt;
  return Math.abs(v) <= hold ? 0 : v - Math.sign(v) * hold;
}

/** Moves the car. Returns true when it has hit a house or the edge of a river. `grip` is 1 on dry asphalt; `grade` is the slope, 0.1 is 10 % uphill. */
export function stepCar(car: CarState, pedals: Pedals, dt: number, grip = 1, town: Town = PRACTICE_TOWN, grade = 0) {
  // Stones hold less than asphalt, above all when they are wet.
  grip = gripOn(surfaceUnder(car, town), grip);
  if (pedals.simulation || car.manual) {
    // Limit the integration interval even when a caller runs at display frequency.
    const steps = Math.ceil(dt * PHYSICS_HZ);
    for (let i = 0; i < steps; i++) {
      const { x, z, heading } = car;
      integrate(car, car.motion ?? atRest(), pedals, dt / steps, grip, town, grade);
      if (corners(car).some((p) => town.hitsBuilding(p) || town.isInWater(p))) {
        Object.assign(car, { x, z, heading, speed: 0, motion: atRest(), abs: undefined });
        return true;
      }
    }
    return false;
  }
  const target = pedals.steer * maxSteer(car.speed);
  car.steer = approach(car.steer, target, dt * (pedals.isWheel ? VEHICLE.wheelSteeringRadiansPerSecond : pedals.steer ? 0.9 : 1.6));

  const sign = car.reverse ? -1 : 1;
  const top = car.reverse ? VEHICLE.reverseSpeed : VEHICLE.easyForwardSpeed;
  let v = Math.max(0, car.speed * sign);
  const brake = Math.max(braking(car, pedals.brake, grip, dt), car.handbrake ? HANDBRAKE * grip : 0);
  if (grade) v = sign * speedOnHill(car, pedals.throttle, brake, grade, grip, dt);
  else {
    v += acceleration(pedals.throttle, v, top, grip) * dt;
    v = Math.max(0, v - (brake + rollingResistance(v)) * dt);
  }
  car.speed = v * sign;

  const before = { x: car.x, z: car.z, heading: car.heading };
  car.heading += turnRate(car, brake, grip) * dt;
  const f = forward(car.heading);
  car.x += f.x * car.speed * dt;
  car.z += f.z * car.speed * dt;
  if (corners(car).some((p) => town.hitsBuilding(p) || town.isInWater(p))) {
    Object.assign(car, before, { speed: 0 });
    return true;
  }
  return false;
}

/** Radians per second. Tyres that brake hard hold less to the side, and then the car pushes outwards. */
function turnRate(car: CarState, brake: number, grip: number) {
  const wanted = (car.speed / CAR.wheelbase) * Math.tan(car.steer);
  const share = Math.min(0.8, brake / (TYRES * grip));
  const sideways = TYRES * grip * Math.sqrt(1 - share * share);
  const most = sideways / Math.max(0.1, Math.abs(car.speed));
  return Math.max(-most, Math.min(most, wanted));
}
