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

Speed (30 and 50 km/h), red lights, stop signs, giving way, people at zebra crossings, distance to the car in
front, signalling, shoulder checks, kerbs, the wrong side of the road and crashes. One serious fault ends the test.
This is simplified and does not replace driving lessons.

## Not in it yet

Real streets, overtaking, parking, side mirrors, weather and night.

## Files

```
src/
  main.ts        starts the game
  core/          the rules; no graphics, no browser
    town/        streets, junction rules, traffic light times, houses
    car/         size and movement of the car
    traffic/     other cars: following a lane, giving way, distance
    pedestrians/ people who cross at the zebra crossings
    exam/        examiner, route and result
      checks/    one file for each group of faults
  render/        the picture (three.js)
    town/        ground, markings, signs, lights, houses, trees, daylight
    car/         cockpit, body, mirror
    traffic.ts   the other cars
    pedestrians.ts  the people
  audio/         engine, signals, voice
  app/           screens, keys, displays, one drive
  styles/        CSS
test/            tests; helpers/robot.ts is a robot driver
```

`core` never imports from the other folders. `render` and `audio` use `core`, and `app` connects everything.

To add a fault: put its text in `core/exam/faults.ts` and report it from a file in `core/exam/checks/`.

All graphics and sounds are made in code. The voice is the German system voice of the computer, if there is one.
three.js (MIT) is the only library that ships with the game.
