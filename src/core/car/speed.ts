/** Convert signed longitudinal velocity in m/s to speed in km/h, including reverse. */
export const speedKmh = (velocity: number) => Math.abs(velocity) * 3.6;

/** Only round for displays and human-readable summaries, never for examiner decisions. */
export const displayedKmh = (velocity: number) => Math.round(speedKmh(velocity));
