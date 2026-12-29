# Phase 4: driver observation and parking

Branch `feature/driver-observation-and-parking`. Details: [docs/OBSERVATION_AND_PARKING.md](docs/OBSERVATION_AND_PARKING.md). States: **implemented**, **partial**, **missing**, **blocked**, **unverified**.

| No. | Requirement | State | Evidence and tests | What is open |
|---|---|---|---|---|
| 1 | One interface for all looks, one clock, no double looks | implemented | `src/core/observation/gaze.ts`, `Observer.ts`, `test/headPose.test.ts` | |
| 2 | Keyboard, wheel, webcam, combined; permission only after a click | implemented | `src/app/webcam/Webcam.ts`, `test/webcam.test.ts` | Permission withdrawn during a drive is tested only as an ended camera |
| 3 | Local, pinned model, loaded on demand, nothing sent | implemented | `tools/quietVision.mjs`, `src/app/webcam/guard.ts`, `test/webcam.test.ts` | |
| 4 | Guided calibration | implemented, unverified with people | `src/core/observation/calibrate.ts`, `test/headPose.test.ts` | Glasses, seats and light need real people |
| 5 | Dwell, hysteresis, age, confidence | implemented | `src/core/observation/headPose.ts`, `test/headPose.test.ts` | |
| 6 | Cockpit view, both sides right, reduced motion | implemented | `src/render/ViewCamera.ts`, live check with a drawn face | |
| 7 | Timing rules, gaps as missing evidence | partial | `src/core/exam/Exam.ts`, `test/rearCamera.test.ts` | There is no own rule for looks before pulling away; it did not exist before either |
| 8 | Rear camera on the display | implemented | `src/render/car/mirrors.ts`, `cockpit/ReverseScreen.ts`, `test/rearCamera.test.ts` | |
| 9 | Lines from the same vehicle model | implemented | `src/core/car/reversing.ts`, `test/reversing.test.ts` | Slopes change only the picture, not the lines |
| 10 | Zones, tones, no false alarms | implemented | `src/app/parkingSensors.ts`, `src/audio/parking.ts` | Two roads one above the other are flat in the map: a car on the other one can be reported |
| 11 | Parking exercises, camera is no look | partial | `test/rearCamera.test.ts`, `test/tasks.test.ts` | Night and rain were not looked at |
| 12 | Costs, clean-up, documents | partial | `test/webcam.test.ts`, measurements in the document | Battery and memory over long drives |

## How to see it

1. *Training and progress → Exercises*, parallel or bay parking, then **R**: the picture behind the car with its way, zones and tones.
2. *Settings → Looking*: choose how you look around. *Settings → Driving*: rear camera and parking tones.
3. *Settings → Looking → Webcam*: switch it on, then *Calibrate*. The line below says where you look.

## Short manual check

1. Choose the webcam and refuse the permission: the text says how to go on, and Z, X and M still work.
2. Calibrate with your own camera, turn to each mirror and shoulder, and compare with the line in the settings.
3. Cover the camera during a drive with a turn: no fault for a missing look, and the report says how many were not judged.
4. Go back to the menu: the light of the camera goes out.
5. Park backwards into a bay: the lines end where the car really comes.
