import { readdirSync, readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { countEvent, isCounting, readCounts, setCounting } from '../src/app/counting';
import { CONSENT_VERSION, EVENTS, keyOf, roughly } from '../src/core/events';

const data = new Map<string, string>();
const ways = { fetch: vi.fn(), sendBeacon: vi.fn(), XMLHttpRequest: vi.fn(), WebSocket: vi.fn() };
beforeEach(() => {
  data.clear();
  vi.stubGlobal('localStorage', { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k) });
  for (const [name, spy] of Object.entries(ways)) vi.stubGlobal(name, spy);
  vi.stubGlobal('navigator', { sendBeacon: ways.sendBeacon });
});
afterEach(() => {
  for (const spy of Object.values(ways)) expect(spy).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
});

describe('counting', () => {
  it('is off without an answer, after a no, with an old yes and with a damaged one', () => {
    const states = [null, { version: CONSENT_VERSION, yes: false }, { version: CONSENT_VERSION - 1, yes: true }, { version: CONSENT_VERSION, yes: 'true' }, 'x'];
    for (const state of states) {
      data.clear();
      if (state) data.set('fahrsimulation-counting', JSON.stringify(state));
      expect(isCounting()).toBe(false);
      countEvent('landingOpened');
      expect(data.has('fahrsimulation-counts')).toBe(false);
    }
  });

  it('keeps only sums, and forgets them when somebody changes their mind', () => {
    setCounting(true);
    countEvent('landingOpened');
    countEvent('landingOpened');
    countEvent('examEnded', 'failed');
    expect(readCounts().events).toEqual({ landingOpened: 2, 'examEnded:failed': 1 });
    setCounting(false);
    expect(data.has('fahrsimulation-counts')).toBe(false);
    countEvent('landingOpened');
    expect(readCounts().events).toEqual({});
  });

  it('takes nothing that is not on the list, such as a street', () => {
    setCounting(true);
    for (const detail of ['Berger Straße 212', '50.11,8.68', '', undefined]) countEvent('startClicked', detail);
    countEvent('landingOpened', 'somebody@example.org');
    countEvent('loadingFinished', '3.14159');
    countEvent('position' as never, '1');
    countEvent('constructor' as never);
    expect(readCounts().events).toEqual({});
    data.set('fahrsimulation-counts', JSON.stringify({ version: 1, events: { 'startClicked:Berger Straße': 1, landingOpened: 2 } }));
    expect(readCounts().events).toEqual({ landingOpened: 2 });
  });

  it('knows only rough times', () => {
    expect([0.4, 4, 11.9, 29, 100, 500, 1700, 99_999].map(roughly)).toEqual(['<2s', '<5s', '<12s', '<30s', '<120s', '<600s', '<1800s', '>=1800s']);
    for (const s of [0.4, 99_999]) expect(keyOf('leftEarly', roughly(s))).not.toBeNull();
    expect(Object.keys(EVENTS).length).toBe(11);
  });

  it('has no way to send anything: no request in its files, and no tracker in the project', () => {
    for (const file of ['src/app/counting.ts', 'src/core/events.ts']) expect(readFileSync(file, 'utf8')).not.toMatch(/fetch\(|sendBeacon|XMLHttpRequest|WebSocket|https?:/);
    const all = readdirSync('src', { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.ts')).map((f) => readFileSync(`src/${f}`, 'utf8')).join('\n');
    expect(all).not.toMatch(/google-analytics|googletagmanager|plausible|matomo|sentry\.io|segment\.com|hotjar/i);
    expect(Object.keys(JSON.parse(readFileSync('package.json', 'utf8')).dependencies)).toEqual(['@mediapipe/tasks-vision', 'three']);
  });
});
