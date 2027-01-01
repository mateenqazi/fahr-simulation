import { CLUTCH, POWERTRAIN, VEHICLE } from '../simulationConfig';
/** Approximate petrol hatchback, six-speed automatic or manual. SI units except engine rpm. */
const { ratios: RATIOS, finalDrive: FINAL_DRIVE, automaticShiftSeconds: SHIFT_TIME } = POWERTRAIN;
export const WHEEL_RADIUS = VEHICLE.wheelRadius;
const IDLE: number = POWERTRAIN.idleRpm;

const engineTorque = (rpm: number) => Math.max(POWERTRAIN.minTorqueNm,
  POWERTRAIN.peakTorqueNm - POWERTRAIN.torqueFalloff * (rpm - POWERTRAIN.peakTorqueRpm) ** 2);
const brakingTorque = (rpm: number) => POWERTRAIN.brakingTorqueNm + POWERTRAIN.brakingNmPerRpm * rpm;
const reverseLimit = (speed: number) => (VEHICLE.reverseSpeed - speed) / VEHICLE.reverseTaper;

export function idle() {
  return { gear: 1, rpm: IDLE, shift: 0, load: 0 };
}
export type Powertrain = ReturnType<typeof idle>;

const ratio = (gear: number) => FINAL_DRIVE * (gear < 0 ? POWERTRAIN.reverseRatio : RATIOS[gear - 1]);
const wheelRPM = (speed: number) => speed * 60 / (2 * Math.PI * WHEEL_RADIUS);

/** Return torque at the contact patch as a signed force (N). */
export function transmission(previous: Powertrain, speed: number, reverse: boolean, throttle: number, dt: number) {
  const direction = reverse ? -1 : 1;
  const forward = Math.max(0, speed * direction);
  const shaft = wheelRPM(forward);
  let gear = reverse ? -1 : Math.max(1, previous.gear);
  let shift = Math.max(0, previous.shift - dt);
  // A downshift must leave room below the upshift threshold, including during kickdown.
  if (!reverse && !shift) {
    const up = 2150 + 3500 * throttle ** 2;
    const coupled = shaft * ratio(gear);
    if (gear < RATIOS.length && coupled > up) gear++;
    else if (gear > 1 && coupled < 1120 + 1700 * throttle ** 3 && shaft * ratio(gear - 1) < up - 300) gear--;
  }
  if (forward < 0.4 && !reverse) gear = 1;
  if (gear !== previous.gear) shift = SHIFT_TIME;
  const reduction = ratio(gear);
  const coupled = shaft * reduction;
  // Converter slip lets the engine idle at a stop and build revs before lock-up.
  const target = Math.min(POWERTRAIN.redlineRpm, Math.max(IDLE + 1150 * throttle, coupled + 130 * throttle));
  const rpm = previous.rpm + (target - previous.rpm) * (1 - Math.exp(-dt / 0.13));
  const clutch = 1 - 0.74 * Math.sin(Math.PI * shift / SHIFT_TIME);
  const limiter = Math.max(0, Math.min(1, (6100 - coupled) / 450, reverse ? reverseLimit(forward) : 1));
  const load = throttle * clutch * limiter;
  const torque = engineTorque(rpm);
  const drive = torque * load * reduction * POWERTRAIN.efficiency / WHEEL_RADIUS;
  const creep = 900 * Math.max(0, 1 - forward / 1.95) * (1 - throttle) * clutch;
  const overrun = Math.min(1, Math.max(0, (coupled - 940) / 480)) * (1 - load) * clutch;
  const engineBrake = brakingTorque(rpm) * overrun * reduction / WHEEL_RADIUS;
  return { gear, rpm, shift, load, force: direction * (drive + creep), engineBrake };
}

/** Clutch travel runs from released (0) to fully depressed (1). */
export function manualGearbox() {
  return { gear: 0, clutch: 0, stalled: false, warning: '', remaining: 0 };
}
export type Manual = ReturnType<typeof manualGearbox>;
export type Shift = number | 'up' | 'down' | 'restart';
export const gearLabel = (gear: number) => gear < 0 ? 'R' : gear === 0 ? 'N' : String(gear);

/** Shifts are discrete events. A refused shift keeps the previous gear. */
export function selectGear(box: Manual, request: Shift, speed: number, clutch: number): Manual {
  const warn = (warning: string) => ({ ...box, warning, remaining: 1.6 });
  const ready = { ...box, warning: '', remaining: 0 };
  if (request === 'restart') {
    if (!box.stalled) return ready;
    return clutch >= CLUTCH.shiftThreshold || box.gear === 0 ? { ...ready, stalled: false } : warn('Press the clutch fully');
  }
  const gear = request === 'up' ? Math.min(RATIOS.length, box.gear + 1)
    : request === 'down' ? Math.max(0, box.gear - 1) : request;
  if (!Number.isInteger(gear) || gear < -1 || gear > RATIOS.length || gear === box.gear) return box;
  if (clutch < CLUTCH.shiftThreshold) return warn('Press the clutch fully');
  if ((gear === -1 && Math.abs(speed) > VEHICLE.directionChangeSpeed) || (gear > 0 && speed < -VEHICLE.directionChangeSpeed)) return warn('Stop before changing direction');
  if (gear && wheelRPM(Math.abs(speed)) * ratio(gear) > POWERTRAIN.redlineRpm) return warn('Too fast for this gear');
  return { ...ready, clutch: Math.min(1, clutch), gear };
}

/** A slipping clutch transmits limited torque. Below idle, sustained load can stop the engine. */
export function manualTransmission(box: Manual, previous: Powertrain, speed: number, throttle: number, dt: number) {
  const { gear, clutch } = box;
  const direction = gear < 0 ? -1 : 1;
  const reduction = gear ? ratio(gear) : 0;
  const coupled = wheelRPM(Math.max(0, speed * direction)) * reduction;
  const bite = gear ? Math.max(0, Math.min(1, (CLUTCH.biteStart - clutch) / CLUTCH.biteRange)) : 0;
  const free = IDLE + throttle * (POWERTRAIN.redlineRpm - IDLE);
  const target = free * (1 - bite) + coupled * bite;
  const initial = previous.rpm || IDLE;
  const revs = initial + (target - initial) * (1 - Math.exp(-dt / (.22 - .1 * bite)));
  const stalled = box.stalled || revs < POWERTRAIN.stallRpm;
  const rpm = stalled ? 0 : Math.min(POWERTRAIN.maxRpm, revs);
  const limiter = Math.max(0, Math.min(1, (POWERTRAIN.redlineRpm - coupled) / 350, gear < 0 ? reverseLimit(-speed) : 1));
  const load = stalled ? 0 : throttle * limiter;
  const torque = engineTorque(rpm);
  // At the bite point, idle torque can move the car without the accelerator.
  // A fully engaged clutch at rest still stalls the engine.
  const idleTorque = stalled ? 0 : 42 * Math.max(0, 1 - coupled / IDLE) * (1 - load);
  const force = direction * (torque * load + idleTorque) * bite * reduction * POWERTRAIN.efficiency / WHEEL_RADIUS;
  const engineBrake = (stalled ? 32 : brakingTorque(rpm) * (1 - load) * Math.max(0, Math.min(1, (coupled - IDLE) / 400))) * bite * reduction / WHEEL_RADIUS;
  return { gear, rpm, load, force, engineBrake, shift: 0, stalled };
}
