/**
 * What a bus or tram does between coming to a stop and leaving it. The doors open only while the wheels stand still, people get off before others
 * get on, and nobody drives off with an open door or somebody in it.
 */
export type StopPhase = 'opening' | 'alighting' | 'boarding' | 'clearing' | 'closing' | 'ready' | 'over';

/** People whom the driver of the simulator can see at this stop. Far away there are none, and the time follows from their number alone. */
export interface StopHost {
  /** Has everybody got off who wanted to? */
  hasAlighted(): boolean;
  /** Has everybody got on who is there? `last` means that nobody new may start. */
  hasBoarded(last: boolean): boolean;
  /** Is nobody in a door or on the way through one? */
  isClear(): boolean;
}

/** How many people get off and on, and whether one of them needs more time, for example with a wheelchair or a pram */
export interface Exchange { off: number; on: number; slow: boolean }

const SECONDS = {
  /** From the stop of the wheels to the release of the doors, and the movement of the leaves; estimated */
  release: 0.5, open: 1.5, close: 2,
  /** Between the warning and the first movement of the leaves */
  warning: 1.2,
  /** For each person at one door, and more for somebody who needs help */
  person: 1.3, slow: 12,
  /** Doors stay open for at least so long, and after this time nobody new gets on */
  least: 5, last: 35,
  /** With the doors closed, before the wheels turn */
  ready: 0.8,
};

export class StopVisit {
  phase: StopPhase = 'opening';
  /** 0 is closed, 1 is open. */
  open = 0;
  /** Seconds in this phase, and since the wheels stand still */
  private inPhase = 0;
  standing = 0;
  /** How often the doors had to open again for somebody */
  reopened = 0;
  host: StopHost | null = null;

  /** With `hasDoors` false, nobody knows the side of the platform: the vehicle waits and its doors stay shut. */
  constructor(readonly exchange: Exchange, private readonly doors: number, private readonly hasDoors = true) {}

  get isOver() {
    return this.phase === 'over';
  }

  /** People may walk through the doors now. */
  get isOpen() {
    return this.open === 1 && (this.phase === 'alighting' || this.phase === 'boarding');
  }

  private go(phase: StopPhase) {
    this.phase = phase;
    this.inPhase = 0;
  }

  private secondsFor(people: number) {
    return Math.ceil(people / this.doors) * SECONDS.person;
  }

  /** `speed` is that of the vehicle, `mayGo` says whether nothing stands in the way of a start. */
  update(dt: number, speed: number, mayGo: () => boolean) {
    // The interlock: without a complete stop, no door moves, and a vehicle that is pushed closes them.
    if (Math.abs(speed) > 1e-3) {
      if (this.open > 0) this.open = Math.max(0, this.open - dt / SECONDS.close);
      return;
    }
    this.standing += dt;
    this.inPhase += dt;
    const { host, exchange } = this;
    switch (this.phase) {
      case 'opening':
        if (!this.hasDoors) {
          // As long as with doors that move
          if (this.inPhase > SECONDS.least + SECONDS.warning + SECONDS.close + this.secondsFor(exchange.off + exchange.on)) this.go('ready');
        } else if (this.inPhase > SECONDS.release) {
          this.open = Math.min(1, this.open + dt / SECONDS.open);
          if (this.open === 1) this.go('alighting');
        }
        return;
      case 'alighting':
        if (host ? host.hasAlighted() : this.inPhase > this.secondsFor(exchange.off)) this.go('boarding');
        return;
      case 'boarding': {
        const isLate = this.standing > SECONDS.last;
        const isDone = host ? host.hasBoarded(isLate) : this.inPhase > this.secondsFor(exchange.on) + (exchange.slow ? SECONDS.slow : 0);
        if (isDone && this.standing > SECONDS.least) this.go('clearing');
        return;
      }
      case 'clearing':
        if (host && !host.isClear()) this.inPhase = 0;
        else if (this.inPhase > SECONDS.warning) this.go('closing');
        return;
      case 'closing':
        if (host && !host.isClear()) {
          // Whoever is in the door makes it open again.
          this.open = Math.min(1, this.open + dt / SECONDS.open);
          if (this.open === 1) {
            this.reopened++;
            this.go('clearing');
          }
          return;
        }
        this.open = Math.max(0, this.open - dt / SECONDS.close);
        if (this.open === 0) this.go('ready');
        return;
      case 'ready':
        if (!mayGo()) this.inPhase = Math.min(this.inPhase, SECONDS.ready);
        else if (this.inPhase > SECONDS.ready) this.go('over');
    }
  }
}
