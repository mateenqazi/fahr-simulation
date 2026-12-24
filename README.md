# Fahrsimulation

A small driving test simulator for the browser. You drive through a practice town; an examiner gives directions in
German and notes your mistakes.

## Start

You need Node.js 20 or newer.

```bash
npm install
npm run dev
```

Open the address that appears in the terminal. `npm test` runs the tests, `npm run build` makes the files for a website in `dist`.

## What it checks

Speed (30 and 50 km/h), red lights, stop signs, signalling, shoulder checks, kerbs, the wrong side of the road and
crashes. One serious fault ends the test. This is simplified and does not replace driving lessons.

## Not in it yet

Other cars and pedestrians (so right-before-left has no effect yet), real streets, side mirrors, weather and night.

## Files

| File | Content |
|---|---|
| `src/town.ts` | Streets, junction rules, traffic light times, houses |
| `src/car.ts` | How the car moves |
| `src/exam.ts` | Directions and faults |
| `src/scene.ts`, `src/carView.ts` | 3D town and car |
| `src/main.ts` | Keys, camera, screens |
| `src/sound.ts` | Engine, indicator and voice |

All graphics and sounds are made in code. The voice is the German system voice of the computer, if there is one.
three.js (MIT) is the only library that ships with the game.
