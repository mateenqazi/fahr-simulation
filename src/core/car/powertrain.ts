/** Approximate petrol hatchback, six-speed automatic. SI units except engine rpm. */
const RATIOS = [3.82, 2.24, 1.52, 1.14, 0.89, 0.72];
const FINAL_DRIVE = 3.86;
export const WHEEL_RADIUS = 0.32;
const IDLE = 820;
const SHIFT_TIME = 0.32;

export function idle() {
  return { gear: 1, rpm: IDLE, shift: 0, load: 0 };
}
export type Powertrain = ReturnType<typeof idle>;

const ratio = (gear: number) => FINAL_DRIVE * (gear < 0 ? 3.52 : RATIOS[gear - 1]);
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
    const up = 2150 + 3000 * throttle ** 2;
    const coupled = shaft * ratio(gear);
    if (gear < RATIOS.length && coupled > up) gear++;
    else if (gear > 1 && coupled < 1120 + 1700 * throttle ** 3 && shaft * ratio(gear - 1) < up - 300) gear--;
  }
  if (forward < 0.4 && !reverse) gear = 1;
  if (gear !== previous.gear) shift = SHIFT_TIME;
  const reduction = ratio(gear);
  const coupled = shaft * reduction;
  // Converter slip lets the engine idle at a stop and build revs before lock-up.
  const target = Math.min(6250, Math.max(IDLE + 1150 * throttle, coupled + 130 * throttle));
  const rpm = previous.rpm + (target - previous.rpm) * (1 - Math.exp(-dt / 0.13));
  const clutch = 1 - 0.74 * Math.sin(Math.PI * shift / SHIFT_TIME);
  const limiter = Math.max(0, Math.min(1, (6100 - coupled) / 450, reverse ? (6 - forward) / 1.2 : 1));
  const load = throttle * clutch * limiter;
  const torque = Math.max(95, 155 - 0.000005 * (rpm - 3350) ** 2);
  const drive = torque * load * reduction * 0.9 / WHEEL_RADIUS;
  const creep = 900 * Math.max(0, 1 - forward / 1.95) * (1 - throttle) * clutch;
  const overrun = Math.min(1, Math.max(0, (coupled - 940) / 480)) * (1 - load) * clutch;
  const engineBrake = (10 + 0.003 * rpm) * overrun * reduction / WHEEL_RADIUS;
  return { gear, rpm, shift, load, force: direction * (drive + creep), engineBrake };
}
