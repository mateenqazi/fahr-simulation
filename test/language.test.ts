import { readdirSync, readFileSync } from 'node:fs';
import { beforeAll, afterAll, describe, expect, it } from 'vitest';
import { HINTS } from '../src/app/hints';
import { explain, STAGES, TASKS, type Fault, type FaultId } from '../src/core/exam';
import { COMPETENCIES, GRADES } from '../src/core/exam/competencies';
import { AREA_OF } from '../src/core/exam/competencies';
import { topics } from '../src/core/learning/topics';
import { REQUIREMENTS } from '../src/core/routing';
import { PRACTICE_TOWN, type Town } from '../src/core/town';
import { count, isKnown, language, openLanguage, preferred, t } from '../src/i18n';
import { words } from '../src/i18n/de';
import { MANOEUVRES, REPLIES, STEPS } from '../src/learn/looks';
import { QUESTIONS } from '../src/learn/questions';
import { frankfurt } from './helpers/city';

beforeAll(() => openLanguage('de'));
afterAll(() => openLanguage('en'));

/** Same in both languages, or no words at all */
const SAME = /^[^a-zA-Z]*$|^(km\/h ·|· ODbL 1\.0|CC BY 4\.0|Open-Meteo|Fahrschule Simulation( Frankfurt)?|Frankfurt|English|Deutsch|Esc|[A-Z])$/;

/** All words that a reader sees in index.html */
function pageTexts() {
  const body = readFileSync('index.html', 'utf8').replace(/^[\s\S]*?<body/, '<body').replace(/<(svg|script|style)[\s\S]*?<\/\1>/g, '');
  const list: string[] = [];
  const open: boolean[] = [];
  for (const [, tag, text] of body.matchAll(/(<[^>]+>)|([^<]+)/g)) {
    if (text !== undefined) {
      const clean = text.replace(/\s+/g, ' ').trim();
      if (clean && !open.includes(true)) list.push(clean);
    } else if (tag.startsWith('</')) open.pop();
    else {
      const own = / lang="|translate="no"/.test(tag);
      if (!own && !open.includes(true)) for (const [, , value] of tag.matchAll(/ (aria-label|placeholder|title|label|alt)="([^"]+)"/g)) list.push(value);
      if (!/^<(input|br|img|meta|link|!)/.test(tag) && !tag.endsWith('/>')) open.push(own);
    }
  }
  return [...new Set(list)].filter((text) => !SAME.test(text));
}

const missing = (list: Iterable<string>) => [...new Set(list)].filter((text) => !isKnown(text));

describe('the language of the page', () => {
  it('follows a choice first, then the browser, and is English otherwise', () => {
    expect(preferred('de', ['en-GB'])).toBe('de');
    expect(preferred(null, ['de-AT', 'en'])).toBe('de');
    expect(preferred(null, ['tr-TR', 'de'])).toBe('de');
    expect(preferred(null, ['tr-TR'])).toBe('en');
    expect(preferred('constructor', [])).toBe('en');
  });

  it('puts values, numbers and plurals in as German does', () => {
    expect(language()).toBe('de');
    expect(t('Question {n} of {all}', { n: 3, all: 1200 })).toBe('Frage 3 von 1.200');
    expect(t('The car rolled back 1.6 metres.')).toBe('Das Auto ist 1,6 Meter zurückgerollt.');
    expect(count(1, 'Your last drive was interrupted after about one minute.', 'x')).toContain('einer Minute');
    expect(t('Something nobody has translated')).toBe('Something nobody has translated');
  });

  it('finds sentences that were put together, also several in a row', () => {
    expect(t('You drove 45 km/h. 30 km/h is allowed. The road was wet.')).toBe('Du bist 45 km/h gefahren. Erlaubt sind 30 km/h. Die Straße war nass.');
    expect(t('Did not give way: 3 times in your last 4 drives.')).toBe('Vorfahrt missachtet: 3-mal in deinen letzten 4 Fahrten.');
    // A short pattern must not touch another sentence.
    expect(t('One kind of thing')).toBe('One kind of thing');
  });
});

describe('German texts', () => {
  it('are there for the whole page', () => expect(missing(pageTexts())).toEqual([]));

  it('are there for hints, topics, exercises and grades', () => {
    expect(missing([...Object.values(HINTS).map((h) => h.text), ...Object.values(topics), ...Object.values(TASKS).flatMap((x) => [x.en, x.help]), ...Object.values(STAGES).map((x) => x.en),
      ...Object.values(COMPETENCIES).map((x) => x.en), ...Object.values(GRADES).map((x) => x.en), ...Object.values(REQUIREMENTS).map((x) => x.en)])).toEqual([]);
  });

  it('are there for each fault, at each kind of junction', () => {
    const towns: Town[] = [PRACTICE_TOWN, frankfurt()];
    const links = towns.flatMap((town) => {
      const kinds = new Map(town.network.links.filter((l) => !l.closed).map((l) => [`${l.arrival.control}${!!l.to.round}${l.path.length - l.from.reach - l.to.reach > 70}`, l]));
      return [...kinds.values()];
    });
    const texts = new Set<string>();
    for (const link of links) for (const id of Object.keys(AREA_OF) as FaultId[]) for (const speed of [0, 11]) for (const looked of [undefined, 3]) {
      const end = link.path.pose(link.path.length - link.to.reach - 2);
      const place = { ...end, time: 20, speed, limit: 50, link, exit: link.to.arms[0].out };
      const { happened, right } = explain({ id, serious: false, weight: 1, time: 1, de: '', en: '', place, looked } satisfies Fault);
      texts.add(happened).add(right);
    }
    expect(texts.size).toBeGreaterThan(120);
    expect(missing(texts)).toEqual([]);
  });

  it('are there for the sentences in the program', () => {
    const files = readdirSync('src/app', { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.ts')).map((f) => `src/app/${f}`).concat('src/landing/index.ts', 'src/learn/LearnPage.ts', 'src/simulator.ts', 'src/core/checkpoint.ts');
    const texts = files.flatMap((file) => readFileSync(file, 'utf8').split('\n')
      .filter((line) => !/^\s*(\/\/|\*|\/\*)|^import|console\./.test(line))
      .flatMap((line) => [...line.matchAll(/'([A-Z][^'\\]* [^'\\]*)'/g)].map(([, text]) => text)));
    expect(texts.length).toBeGreaterThan(150);
    const german = /^Frankfurt $|Übung|Prüfung|Nicht bestanden|^Fahrschule/;
    expect(missing(texts.filter((text) => !german.test(text)))).toEqual([]);
  });

  it('keep the same places for values', () => {
    const places = (text: string) => [...text.matchAll(/\{\w+\}/g)].map(([p]) => p).sort();
    for (const [en, de] of Object.entries(words)) {
      expect(places(de), en).toEqual(places(en));
      expect(de.trim(), en).not.toBe('');
    }
  });

  it('are complete in the quiz', () => {
    for (const q of QUESTIONS) for (const text of [q.seen, q.ask, q.why, ...q.answers]) expect(text.de && text.en && text.de !== text.en).toBeTruthy();
    for (const text of [...Object.values(STEPS), ...Object.values(REPLIES), ...MANOEUVRES]) expect(text.de && text.de !== text.en).toBeTruthy();
  });
});
