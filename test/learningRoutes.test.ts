import { expect, it } from 'vitest';
import { nearby, topicSession } from '../src/app/training/topics';
import { prepareSession } from '../src/core/session';
import { PRACTICE_TOWN, turnInto } from '../src/core/town';
import { resolveRoute } from '../src/core/routing';
import { frankfurt } from './helpers/city';

it('starts beginners on a connected approach with a real right turn on both maps', () => {
  for (const town of [PRACTICE_TOWN, frankfurt()]) {
    const lesson = nearby(town, 'right', true);
    expect(lesson?.route).toBeDefined();
    const [from, to] = resolveRoute(town, lesson!.route!).links;
    expect(turnInto(from, to)).toBe('right');
    expect(from.lanes).toHaveLength(1);
    const options = prepareSession(town, { ...lesson!, kind: 'free', route: undefined, preparation: true });
    expect(options.preparation).toBeTruthy();
    expect(options.start?.link).toBe(from);
  }
});

it('offers repeated manoeuvres and a cyclist approach in Frankfurt', () => {
  const town = frankfurt();
  expect(topicSession(town, 'parallel')).toMatchObject({ task: 'parallel', repeat: 3 });
  expect(topicSession(town, 'cyclist').route).toBeDefined();
});
