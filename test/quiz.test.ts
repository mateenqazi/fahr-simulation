import { afterEach, describe, expect, it, vi } from 'vitest';
import { topics } from '../src/core/learning/topics';
import { publicLink } from '../src/landing';
import { MANOEUVRES, nextStep, STEPS, type Step } from '../src/learn/looks';
import { inOrder, noteAnswer, noteLooks, readQuiz } from '../src/learn/progress';
import { QUESTIONS } from '../src/learn/questions';
import { drawScene } from '../src/learn/scenes';

function storage() {
  const data = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) });
  return data;
}
afterEach(() => void vi.unstubAllGlobals());

describe('the quiz', () => {
  it('covers what the specification names, each question once and with its section of the law', () => {
    expect(new Set(QUESTIONS.map((q) => q.id)).size).toBe(QUESTIONS.length);
    for (const q of QUESTIONS) {
      expect(q.law).toMatch(/^§ \d+/);
      expect(new Set(q.answers.map((a) => a.en)).size).toBe(3);
      if (q.practise) expect(topics).toHaveProperty(q.practise);
    }
    const ids = QUESTIONS.map((q) => q.id);
    for (const id of ['right-first', 'stop', 'rain-speed', 'arrows', 'right-walkers', 'right-cyclist', 'tram', 'bus', 'merge']) expect(ids).toContain(id);
  });

  it('does not offer to practise what the map does not have', () => {
    for (const id of ['merge', 'corridor']) expect(QUESTIONS.find((q) => q.id === id)!.practise).toBeUndefined();
  });

  it('does not give the answer away by its length', () => {
    for (const language of ['en', 'de'] as const) {
      const longest = QUESTIONS.filter(({ answers: [right, ...wrong] }) => wrong.every((w) => w[language].length < right[language].length)).length;
      expect(longest / QUESTIONS.length, language).toBeLessThan(0.6);
    }
  });

  it('has a drawing with words for each scene', () => {
    for (const { scene, seen } of QUESTIONS) {
      const svg = drawScene(scene, seen.en);
      expect(svg).toContain(`aria-label="${seen.en}"`);
      expect(svg).not.toMatch(/undefined|NaN/);
    }
    expect(drawScene({ road: 'street' }, 'a "b" <c> & d')).toContain('aria-label="a &quot;b&quot; <c> &amp; d"');
  });

  it('asks again what was wrong, and survives a damaged storage', () => {
    const data = storage();
    const [a, b, c] = QUESTIONS;
    noteAnswer(a.id, true);
    noteAnswer(b.id, false);
    expect(inOrder([a, b, c], readQuiz()).map((q) => q.id)).toEqual([c.id, b.id, a.id]);
    noteLooks('left');
    expect(readQuiz().looks).toEqual({ left: 1 });
    for (const bad of ['{', 'null', '{"answers":{"x":{"right":"9"}},"looks":{"y":1.5}}']) {
      data.set('fahrsimulation-quiz', bad);
      expect(readQuiz()).toEqual({ answers: {}, looks: {} });
    }
  });
});

describe('looks and signals', () => {
  it('want mirror, signal and shoulder in this order, to the right side', () => {
    for (const { steps } of MANOEUVRES) {
      expect(steps.map((step, n) => nextStep(steps, n, step))).toEqual(['good', 'good', 'done']);
      expect(nextStep(steps, 0, steps[2])).toBe('early');
      expect(nextStep(steps, 1, steps[0])).toBe('missing');
      const other = (Object.keys(STEPS) as Step[]).find((s) => !steps.includes(s))!;
      expect(nextStep(steps, 1, other)).toBe('wrongSide');
    }
  });
});

describe('the link to share', () => {
  it('has nothing about the visitor in it', () => {
    expect(publicLink('https://example.org/fahr-simulation/index.html?lang=de&webgl#x')).toBe('https://example.org/fahr-simulation/');
    expect(publicLink('http://localhost:5173/?about')).toBe('http://localhost:5173/');
  });
});
