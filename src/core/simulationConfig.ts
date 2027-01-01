/**
 * Shared simulator tuning. Keep this module independent of the browser and game state.
 * Distances are metres, times seconds and speeds m/s unless a name says otherwise.
 * Share values by physical meaning, not merely because the numbers happen to match.
 */
export const PHYSICS_HZ = 120;
export const STEP_SECONDS = 1 / PHYSICS_HZ;
export const GRAVITY = 9.81;

export const VEHICLE = {
  trackWidth: 1.54,
  wheelRadius: .32,
  reverseSpeed: 6,
  reverseTaper: 1.2,
  wheelSteeringRadiansPerSecond: 2.4,
  easyForwardSpeed: 42,
  easyAcceleration: 3.4,
  easyRollingResistance: .25,
  easyDrag: .0009,
  directionChangeSpeed: .3,
} as const;

export const POWERTRAIN = {
  ratios: [3.82, 2.24, 1.52, 1.14, .89, .72],
  reverseRatio: 3.52,
  finalDrive: 3.86,
  efficiency: .9,
  idleRpm: 820,
  stallRpm: 450,
  redlineRpm: 6250,
  maxRpm: 6500,
  automaticShiftSeconds: .32,
  // Torque curve in Nm, relative to peak torque speed.
  peakTorqueNm: 186,
  peakTorqueRpm: 3350,
  minTorqueNm: 95,
  torqueFalloff: .000006,
  brakingTorqueNm: 10,
  brakingNmPerRpm: .003,
} as const;

/** Normalised pedal travel, 0 released and 1 fully depressed. */
export const CLUTCH = {
  shiftThreshold: .9,
  biteStart: .75,
  biteRange: .55,
  keyboardReleasePerSecond: 1.6,
} as const;

export const FRAME_TIMING = {
  lateSeconds: 1 / 45,
  smoothSeconds: 1 / 55,
  slowDrivingSeconds: 1 / 35,
  sampleSeconds: 1.5,
  trimFraction: .1,
  hitchSeconds: .05,
  hitchMultiple: 2,
  minHitches: 3,
  hitchFraction: .075,
} as const;

export const BRIDGES = {
  interactionRange: 18,
  groundPedestrianClearance: 2.5,
} as const;

/** Simulator scoring thresholds. Evidence uses the same values as detection. */
export const SPEED_CHECK = {
  toleranceKmh: 4,
  seriousExcessKmh: 20,
  durationSeconds: 2.5,
  seriousDurationSeconds: 1,
  repeatSeconds: 10,
} as const;
