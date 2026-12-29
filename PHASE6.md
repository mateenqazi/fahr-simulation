# Phase 6: reliability, accessibility and growth

Branch `feature/platform-reliability-and-growth`. States: **implemented**, **partial**, **missing**, **blocked**, **unverified**.

| No. | Requirement | State | Evidence and tests | What is open |
|---|---|---|---|---|
| 1 | Measure first | partial | Table below, `tools/budget.mjs` | One computer, one browser, no slow network; script parsing was not timed alone |
| 2 | First page | implemented | `index.html`, `src/landing`, looked at in the browser on a wide and a narrow window | |
| 3 | Load the engine only when needed | implemented | First page 120 kB, 7 kB of it scripts; `tools/budget.mjs` fails when the engine gets into it | No offline use: without a connection, there is an explanation and a button |
| 4 | German and English | implemented | `src/i18n`, `test/language.test.ts` | The German texts were not read by a second person. The street study keeps some German words in English. Other languages are prepared, not translated |
| 5 | Quiz | implemented | 17 questions, `src/learn/questions.ts`, `test/quiz.test.ts` | The rules were compared with a copy of the StVO, see below |
| 6 | Looking around without a car | implemented | `src/learn/looks.ts`, `test/quiz.test.ts` | |
| 7 | Useful on a phone | partial | Quiz, looks, place, sharing; narrow window in the browser | No map to explore without the simulator; no real phone was used |
| 8 | Accessibility and metadata | partial | Labels, focus, keyboard, `SITE_URL` for whole addresses | No screen reader and no contrast tool was used |
| 9–10 | Optional counting | implemented | `src/core/events.ts`, `test/counting.test.ts`, [docs/PRIVACY.md](docs/PRIVACY.md) | Only on the device: there is no approved address to send to |
| 11–12 | A lost picture | implemented | `src/app/recovery.ts`, `src/core/checkpoint.ts`, `test/recovery.test.ts`, `test/entry.test.ts`; a real loss with WebGL in the browser | A real WebGPU loss was not forced. New resources come with a new load of the page after a click |
| 13 | Automatic browser tests | **blocked** | | Needs a browser tool from npm and its browser as a download |
| 14 | Performance budgets | partial | Sizes in CI; times below | The warm start misses its target; no computer with integrated graphics of another maker |
| 15 | Drives at night | partial | `test/nightly`, 92 drives, 148 km | No hazards, bridges, parking or comparison of pictures |
| 16 | CI | partial | `.github/workflows/ci.yml`, `nightly.yml`, `tools/checkSite.mjs` | The workflows have not run on a server: nothing was pushed |

## Measurements

29 December 2026, Apple M1 with 16 GB, browser of the desktop app, WebGPU, production build on the same computer, other programs running.

| What | Result | Target |
|---|---|---|
| First page readable, cold (one run) | 0.25 s, 10 requests, 123 kB | under 2 s: met |
| *Start driving* to the menu, cold (one run) | 7.4 s | under 12 s: met |
| Page to the menu for those who come back (two runs) | 8.2 s and 8.0 s | under 5 s: **missed** |
| Menu to the beginning of a drive | 0.2 s | |
| One picture, medium quality, 1433 × 1075, 27 cars (development build, 400 pictures) | median 4.4 ms, p95 17.4 ms, p99 28.5 ms | |
| Memory over five drives in a row | 597 to 633 MB, 851 to 853 shapes, 401 to 402 textures: no steady growth of shapes or textures | limited |

Pictures per second were **not measured**: the window was covered, and a covered window draws once a second.

## Found by the drives

A careful driver who stopped near a crossing at the end of the test waited for ever, because the place does not count and nobody said so. Now the examiner asks for another place (`test/pullOverWord.test.ts`).

## The law behind the quiz

The official page (gesetze-im-internet.de) did not answer. The sections were read on 29 December 2026 in a copy (dejure.org), which shows older versions of some of them. The StVO was changed on 21 December 2026. **Read the sections again on the official page before publishing.**

## How to see it

1. First page: open the simulator in a private window, or add `?about` to the address.
2. Quiz and *Mirror, signal, shoulder*: on the first page, or *Training and progress → Quiz*.
3. German: at the top of the first page, or *Settings → Driving → Language of the page*.
4. An interrupted drive: start one, reload the page after ten seconds, then *Resume as practice* in the menu.

## Short manual check

1. Private window: the first page appears at once; *Start driving* leads to the menu, and the next visit goes there directly.
2. Start a test, reload after ten seconds: the menu offers the drive, and it goes on without a grade.
3. Choose German, drive with a fault, and save the report: everything is German.
4. Open the first page on a phone, answer a question and share the link.

## Checks

```bash
npm test
npm run build && node tools/budget.mjs && node tools/checkSite.mjs
SEED=1 PART=1/4 npx vitest run --config test/nightly/vitest.config.mjs
```
