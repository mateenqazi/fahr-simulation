# What the simulator keeps and sends

Checked on 29 December 2026 in the code and in the browser. Nothing is sent to the owner of the page.

## In this browser

| Key | Content | How to delete it |
|---|---|---|
| `fahrsimulation` | Settings, with the chosen district and street | Site data of the browser |
| `fahrsimulation-drives` | Up to 150 drives with results, fault measurements, observation gaps and reviewed contacts | *Progress → Delete all drives* |
| `fahrsimulation-routes`, `-last-test` | Saved routes, the way of the last test | *Routes*, or site data |
| `fahrsimulation-checkpoint` | Place, time and kind of an unfinished drive; deleted at its end, ignored after 12 hours | *Forget it* in the menu |
| `fahrsimulation-quiz` | How often a question was answered right or wrong | Site data |
| `fahrsimulation-language`, `-visited`, `-fullscreen`, `menuMusic`, `firstDriveDone` | Choices | Site data |
| `fahrsimulation-counting`, `-counts` | The answer about counting, and the sums | Switch it off: the sums are deleted at once |

## Requests to others

Only *Settings → Traffic → Frankfurt weather*, off at first, asks Open-Meteo directly. Everything else comes from the address of the page itself.

## Counting on this device

Off until somebody allows it; both answers are the same size, and it can be taken back in the settings. An older consent does not count when the text or the fields change (`CONSENT_VERSION` in `src/core/events.ts`, now 1).

| Event (schema 1) | Detail |
|---|---|
| `landingOpened`, `firstDriveDone`, `trainingRepeated`, `qualityReduced`, `pictureLost` | none |
| `startClicked` | `menu`, `first` or `topic` |
| `loadingFinished`, `leftEarly` | rough time: under 2, 5, 12, 30, 120, 600, 1800 seconds, or more |
| `loadingFailed` | `offline`, `graphics` or `code` |
| `examStarted` / `examEnded` | `exam`, `practice` / `passed`, `failed`, `cancelled` |

Only sums are kept: no single events, no time of day, no identifier. Places, streets, routes, controls and pictures cannot be written, because only the values of this table are accepted (`test/counting.test.ts`).

**There is no transport.** Sending sums anywhere needs an address approved by the owner, a new consent text and a new consent version. How long an external service may keep them has to be decided then.
