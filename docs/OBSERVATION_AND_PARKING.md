# Looking around and parking

## How the simulator knows where you look

*Settings → Looking* offers four choices: keyboard, steering wheel buttons, webcam, and all together. The keys Z, X and M work with every choice and count more than the camera.
All of them become the same few looks (`src/core/observation/gaze.ts`): road, mirror in the middle, left mirror, right mirror, left shoulder, right shoulder, *unknown*, *unavailable*.
They carry the time of the drive at which they were true, so a late picture of a camera belongs to its own moment. One look that two devices report is one look.

## The webcam

It is **off** until somebody chooses it and clicks *Switch the camera on* or starts a drive with it. Nothing is asked when the page opens.

| | |
|---|---|
| What is used | [MediaPipe Tasks Vision 1.5.0](https://www.npmjs.com/package/@mediapipe/tasks-vision) and its Face Landmarker model, both Apache 2.0; sizes and hash in [CREDITS.md](../CREDITS.md) |
| Where | in a worker on this computer, on the graphics card, else on the processor |
| How often | at most 15 pictures a second of 320 × 240, fewer when the model needs more than half of the time |
| What leaves the worker | time, number of faces, two angles and an estimated confidence. No picture, no points of the face |
| What is kept | the angles of the calibration and three settings, in this browser only |
| What is not done | no recording, no recognition of a person, no age, sex or mood |
| When it ends | with *Switch the camera off*, another choice, the way back to the menu, a closed page, an unplugged camera or an error. During a pause, no picture is looked at |

**The library sends statistics about its use to Google and has no switch for that.** That was found in its code and its README (privacy notice of 5 June 2026). Three things stop it:
`tools/quietVision.mjs` takes the sending out, and the build stops if the library looks different or a finished file knows an address of Google; the worker can load only the model and the
library from this website (`src/app/webcam/guard.ts`); and `test/webcam.test.ts` checks both. After an update of the package, read its code again.

**Turning the head does not prove where the eyes look.** A look needs 0.16 seconds at its place and has to turn back clearly before it ends. With two faces, no face, little light, a face at the edge or
turned very far, the answer is *unknown*: it gives no credit. For ten seconds after such a gap, a look that seems to be missing is no fault either; the report counts it as *not judged*, and the area
*Observation* shows *Not assessed* instead of a good grade.

**Calibration** leads through six positions. Each can be skipped except the first one. Small movements are enough (9 degrees for a shoulder), a camera beside the screen is fine, and a camera that
already mirrors its picture can be swapped. Sensitivity, free zone and calm can be changed. The preview is shown only on request, turned round like a mirror; the angles do not come from it.

In *Settings → Looking*, select *Webcam* or *All together*, allow the camera and calibrate while facing the road. With *Follow head movements* enabled, the cockpit turns continuously left and right and tilts up and down. A comfortable turn to a calibrated shoulder gives a full side view. Return to neutral to centre it. If tracking is lost, the view eases back to centre. Keyboard and wheel looks take priority. Switch this option off to return to the discrete mirror and shoulder views. Moving the view alone earns no exam credit.

With *reduced motion* in the system settings, the view turns only a third of the way and more slowly.

## The rear camera

In reverse, the screen in the middle shows a real second picture from the tailgate instead of the map, turned round like a mirror. The map is back as soon as reverse is left.

- The lines are the way of the rear corners with the front wheels as they are now, from the same geometry as the driving model (`src/core/car/reversing.ts`): the realistic model turns around the rear
  axle, the easy one around the middle. Compared with driven ways of 0.5, 1.5 and 3 metres at eight steering angles, the corners are less than 6 cm off.
- Zones end 0.5 m, 1.5 m and 3.5 m behind the bumper. They differ in colour, kind of line and words.
- The sensors look along the whole way of the body, also at the front that swings out. They know cars, people, poles, trees, barriers, houses and water. Kerbs, the slope of the ground and things that are
  1.2 m higher or lower are left out. The tones get faster and can be switched off.
- The camera never counts as looking around. An exercise without a look into a mirror or over a shoulder keeps its fault.

Height (0.94 m), tilt and angle of the lens are chosen to look right and are not those of a certain car. The real car has a slight fish eye, this one not. The body of the own car is not in the picture.

## Checks

| | |
|---|---|
| Looks, calibration, order of time | `test/headPose.test.ts`, with calculated movements only |
| Permission, refusal, unplugging, clean-up, privacy | `test/webcam.test.ts`, with a played browser |
| Lines and sensors against the physics | `test/reversing.test.ts` |
| Lens, display, exercises | `test/rearCamera.test.ts` |
| Finished website with the real model | by hand on 29 December 2026, with a **drawn** face instead of a camera: a turn to each side gave the right mirror, and all requests went to the own address |

No real person and no real camera was used for any check. How well it works with glasses, in the evening or with different people is **unverified**.

One picture of a drive took 4.0 to 4.4 ms forwards and 2.6 to 4.3 ms in reverse (WebGPU, medium graphics, one computer, 60 pictures each): the camera and the mirrors take turns. Battery, memory over
long drives and the cost of the model on slow computers were not measured.
