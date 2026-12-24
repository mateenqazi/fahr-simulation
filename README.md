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
front, signalling, mirror and shoulder checks and their timing (missing, too early, too late, wrong side),
headlights, wipers and the parking brake, kerbs, the wrong side of the road and crashes. One serious fault ends the test. This is
simplified and does not replace driving lessons.

## Help while driving

A hint above the steering wheel says what to do next, for example *Look into the mirror* or *Slow to 15*. For a real
test, switch the hints off in the menu. Every drive begins with the parking brake on: `H` releases it. The navigation
shows the direction only when the examiner has said it. The keys on the steering wheel are only for the look.

## Picture

Drawn with WebGPU, or with WebGL 2 in browsers without it (`?webgl` in the address tests this). In the menu you choose
the time (day, evening, night), the weather (clear, rain, fog) and the graphics. *Automatic* measures the speed and
lowers or raises the quality by itself. In rain, the tyres hold less:
braking takes about 60% longer, and ABS works earlier.

## Not in it yet

Real streets, overtaking and parking.

## Files

```
src/
  main.ts        starts the game
  core/          the rules; no graphics, no browser
    conditions.ts   time and weather, and what they mean for driving
    town/        the road network (junctions, roads, lanes, kerbs), zebra crossings, houses, traffic light times;
                 practiceTown.ts is the list of junctions and roads that makes the town
    car/         size and movement of the car
    traffic/     other cars: following a lane, giving way, distance
    pedestrians/ people who cross at the zebra crossings
    exam/        examiner, route and result
      checks/    one file for each group of faults
      advice.ts  what a driving instructor would say now
  render/        the picture (three.js)
    View.ts      puts everything together
    conditions.ts, quality.ts   time, weather and graphics levels
    surfaces/    asphalt, bricks, plaster, grass: calculated, not loaded
    sky/         sky, sun, fog, shadows
    town/        ground, road details, markings, signs, lamps, houses, gardens, trees
    models/      loads the car and people files and joins their small pieces
    car/         outside of the cars, windscreen, mirrors
      cockpit/   dashboard, steering wheel and its keys, instruments, navigation, materials and light inside
    people/      clothes and walking
  audio/         engine, rain, signals, voice
  app/           screens, keys, settings, one drive
  styles/        CSS
public/          3D models and the texture reader
test/            tests; helpers/robot.ts is a robot driver, helpers/crookedTown.ts a second town with bent roads
```

`core` never imports from the other folders. `render` and `audio` use `core`, and `app` connects everything.

To add a fault: put its text in `core/exam/faults.ts` and report it from a file in `core/exam/checks/`.

The town, the cockpit and the sounds are made in code. The cars and people are free models, see [CREDITS.md](CREDITS.md).
The voice is the German system voice of the computer, if there is one. three.js (MIT) and its texture reader Basis
Universal (Apache 2.0) ship with the game.
