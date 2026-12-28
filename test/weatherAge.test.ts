import { afterEach, expect, it, vi } from 'vitest';
import { OLD, renewWeather } from '../src/app/weatherAge';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('asks for old live weather again, only when it is on and somebody uses the menu', () => {
  vi.useFakeTimers({ now: Date.UTC(2026, 11, 28) });
  const events = new Map<string, (event: unknown) => void>();
  const asked = vi.fn();
  const live = { checked: false, dispatchEvent: (event: Event) => { asked(event.type); events.get('change')!({ target: live }); } };
  const body = { dataset: { screen: 'menu' } };
  vi.stubGlobal('document', { hidden: false, body, getElementById: () => live, addEventListener: (kind: string, fn: (event: unknown) => void) => events.set(kind, fn) });
  renewWeather();
  const move = () => events.get('pointermove')!({});
  move();
  expect(asked).not.toHaveBeenCalled();
  live.checked = true;
  events.get('change')!({ target: live });
  move();
  vi.advanceTimersByTime(OLD - 1);
  move();
  expect(asked).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);
  body.dataset.screen = 'drive';
  move();
  expect(asked).not.toHaveBeenCalled();
  body.dataset.screen = 'menu';
  move();
  move();
  expect(asked).toHaveBeenCalledTimes(1);
  expect(asked).toHaveBeenCalledWith('change');
});
