import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

it('links 100 distinct simulation checks to existing test cases', () => {
  const catalogue = readFileSync('SIMULATION_RULES.md', 'utf8');
  const checks = [...catalogue.matchAll(/^(\d+)\. \[(.+)\]\((test\/\w+\.test\.ts)\)$/gm)];
  expect(new Set(checks.map(match => match[2])).size).toBe(100);
  checks.forEach(([, number, title, path], i) => {
    expect(Number(number)).toBe(i + 1);
    expect(readFileSync(path, 'utf8').toLowerCase()).toContain(title.toLowerCase());
  });
});
