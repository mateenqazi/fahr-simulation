# Contributing to Fahrschule Simulation Frankfurt

Read the [community guidelines](CODE_OF_CONDUCT.md) before participating. For a suspected vulnerability, follow the [private reporting instructions](SECURITY.md).

## Report a driving problem

Search [existing issues](https://github.com/mateenqazi/fahr-simulation/issues) first. Include the browser, driving mode, vehicle, weather, time of day and the steps that reproduce the problem. Describe the expected and actual behaviour. For map problems, include the public intersection and direction of travel. A short recording or replay helps if it contains no private information.

## Work on a change

1. Discuss large map imports or changes to exam scoring in an issue before doing extensive work. Check [simulation rules and limitations](SIMULATION_RULES.md).
2. Fork the repository, clone your fork and create a topic branch from the latest upstream `main`.
3. With Node.js 22.12 or later and npm installed, run the following from the repository root.

```sh
npm ci
npm run dev
```

Open the local address printed by Vite. Try the practice town for quick checks and Frankfurt for real street geometry. Edit source files instead of generated files in `dist/`.

## Verify the change

Add a regression test for a bug when possible. For example, to run just the entry animation tests, use `npm test -- test/entry.test.ts`. Before submitting, run the full checks in a separate terminal.

```sh
npm test
npm run build
```

For visible changes, describe the browser, viewport and scene you checked. For audio, check mute, pause and resume. If you could not run a check, say which one and why.

## Open a pull request

- Target `main`. Explain the problem, your change and how you tested it. Link related issues and include before-and-after screenshots for visual changes.
- Submit only material you can share. Original code contributions use the [MIT License](LICENSE). For data, artwork, audio or libraries, provide provenance, redistribution terms and any required attribution. Update [credits](CREDITS.md) and [in-game notices](public/credits.html) as appropriate. Preserve the Frankfurt database’s [separate license](public/maps/LICENSE.txt).
- Keep credentials and personal information out of commits, logs and recordings. Commit lockfile changes with dependency changes.
- A maintainer must authorize workflows for external forks. CI checks the production build and four test partitions. Keep the branch up to date with `main`, address review comments and wait for `CI passed`. A maintainer decides when to merge.
