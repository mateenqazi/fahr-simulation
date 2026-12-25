/** The smooth way from one lane into another: how far a car is still beside the middle of its new lane */
export class Shift {
  /**
   * It begins at `start` and takes `length` metres. There, the car is `from` metres to the right of the new lane, and
   * `slope` is its direction: metres to the right for each metre ahead. A new change may still be broken off.
   */
  constructor(readonly side: -1 | 1, private readonly start: number, readonly length: number, private readonly from: number, private readonly slope = 0, readonly isNew = true) {}

  /** From 0 at the beginning to 1 at the end */
  share(s: number) {
    return Math.min(1, Math.max(0, (s - this.start) / this.length));
  }

  at(s: number) {
    const { from, slope, length } = this;
    const u = this.share(s);
    return {
      right: from * (2 * u ** 3 - 3 * u ** 2 + 1) + slope * length * (u ** 3 - 2 * u ** 2 + u),
      slope: (from / length) * (6 * u ** 2 - 6 * u) + slope * (3 * u ** 2 - 4 * u + 1),
    };
  }

  /** The speed in m/s at which the passengers are not pushed to the side too hard */
  get fastest() {
    return this.length * 0.32;
  }
}
