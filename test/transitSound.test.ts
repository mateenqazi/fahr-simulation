import { afterEach, describe, expect, it, vi } from 'vitest';
import { StopVisit, type StopPhase } from '../src/core/transit/StopVisit';
import { motorOf, StopCues } from '../src/audio/transit';

const visitIn = (phase: StopPhase) => Object.assign(new StopVisit({ off: 1, on: 1, slow: false }, 2), { phase });
const vehicle = (model: 'bus' | 'tram', x: number, phase: StopPhase | null) => ({ x, z: 0, heading: 0, speed: 0, model, visit: phase && visitIn(phase) });
const HERE = { x: 0, z: 0 };

describe('the sounds of a stop', () => {
  it('make one sound for each step, not one for each picture', () => {
    const cues = new StopCues();
    const bus = vehicle('bus', 10, null);
    const heard: string[] = [];
    let now = 0;
    for (const phase of [null, 'opening', 'alighting', 'boarding', 'clearing', 'closing', 'ready', null] as const) {
      bus.visit = phase && visitIn(phase);
      for (let k = 0; k < 180; k++) heard.push(...cues.update((now += 1 / 60), HERE, [bus]).map((c) => c.cue));
    }
    expect(heard).toEqual(['open', 'warning', 'close', 'leave']);
  });

  it('do not repeat the warning for ever when somebody stays in the door', () => {
    const cues = new StopCues();
    const bus = vehicle('bus', 10, 'opening');
    let [now, warnings] = [0, 0];
    cues.update(now, HERE, [bus]);
    for (let n = 0; n < 12; n++) for (const phase of ['clearing', 'closing'] as const) {
      bus.visit = visitIn(phase);
      warnings += cues.update((now += 4), HERE, [bus]).filter((c) => c.cue === 'warning').length;
    }
    expect(warnings).toBe(2);
  });

  it('come from the nearest vehicle only, and not from far away or halfway through', () => {
    const cues = new StopCues();
    const [near, other, far, late] = [vehicle('bus', 8, 'opening'), vehicle('tram', 20, 'opening'), vehicle('bus', 90, 'opening'), vehicle('bus', 5, 'closing')];
    expect(cues.update(0, HERE, [far, other, near, late])).toEqual([{ cue: 'open', car: near }]);
  });

  it('let the motor of a bus sound higher when it is faster', () => {
    expect(motorOf(10).tone).toBeGreaterThan(motorOf(0).tone * 1.5);
    expect(motorOf(0).level).toBeGreaterThan(0.2);
    expect(motorOf(30).level).toBeLessThanOrEqual(1);
  });
});

describe('with a pause', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('everything falls silent, stays quieter in the cabin, and no part is left behind', async () => {
    const made: { stopped?: boolean; disconnected: boolean; onended?: () => void; isOnce: boolean }[] = [];
    const params: Record<string, number>[] = [];
    const param = () => {
      const p = { value: 0, setTargetAtTime: (v: number) => void (p.value = v), setValueAtTime: () => {}, linearRampToValueAtTime: () => {}, exponentialRampToValueAtTime: () => {} };
      params.push(p as never);
      return p;
    };
    const gains: { value: number }[] = [];
    const node = () => {
      const n = { gain: param(), frequency: param(), Q: param(), pan: param(), connect: (to: unknown) => to, disconnect: () => void (entry.disconnected = true), start: () => {}, stop: () => void (entry.isOnce = true), onended: undefined as (() => void) | undefined };
      const entry = { disconnected: false, isOnce: false, get onended() { return n.onended; } };
      made.push(entry);
      gains.push(n.gain);
      return n;
    };
    const ctx = { currentTime: 0, sampleRate: 100, destination: {}, resume: async () => {}, createGain: node, createOscillator: node, createBiquadFilter: node, createStereoPanner: node, createBufferSource: node, createBuffer: () => ({ getChannelData: () => new Float32Array(100) }) };
    vi.stubGlobal('AudioContext', function () { return ctx; });
    vi.resetModules();
    const { startSound } = await import('../src/audio/context');
    const { transitSound } = await import('../src/audio/transit');
    startSound();
    const bus = vehicle('bus', 10, 'opening');
    const driver = { ...HERE, heading: 0, speed: 0 };
    const people = [{ x: 4, z: 1 }, { x: 5, z: 1 }, { x: 5, z: 2 }];
    const loud = () => gains.reduce((sum, g) => sum + g.value, 0);
    transitSound(driver, [bus], false, undefined, people);
    const outside = loud();
    transitSound(driver, [bus], true, undefined, people);
    expect(loud()).toBeLessThan(outside);
    expect(made.filter((m) => m.isOnce).length).toBeGreaterThan(0);
    transitSound();
    expect(loud()).toBeLessThan(0.0011);
    for (const m of made) if (m.isOnce) m.onended?.();
    expect(made.filter((m) => m.isOnce).every((m) => m.disconnected)).toBe(true);
  });
});
