# tank-15 — Split `scene.ts` into smaller files   🤖

**Goal:** `src/display/scene.ts` (almost 3,000 lines) is split by job, so that a person or an agent only has to read the part that a change is about. **Nothing on the screen changes.**

**Start only when** back-01 and back-03 are merged, and no other build changes `scene.ts`.

## The most important rule: move, don't improve
- Code is moved as it is. Same calculations, same order of steps in a frame, same order of calls to `Math.random()`, same numbers, same comments. Allowed: `this.x` becomes a parameter or a field of the new class, plus imports and exports.
- No bug is fixed and nothing is made faster, renamed or tidied up on the way. Anything that looks wrong goes into the report.
- **No existing test is changed,** neither unit nor browser, `@show` included. No new dependencies.
- `main.ts` keeps importing from `./scene`, with the same names. `window.__lc.display` stays the same.
- **No new objects per frame** compared with today: 40 animals run through these functions 60 times a second.

## The new files, in `src/display/scene/`
Functions are named here, not line numbers, because back-01 and back-03 move the lines.

| File | What moves there |
|---|---|
| `constants.ts` | camera, depth, fog, speed and render order numbers that more than one file needs |
| `fishEntry.ts` | the types `FishEntry`, `BodyWaveUniforms`, `AlphaGrid`, `SavedFishVisualState` |
| `loadImage.ts` | `loadImage`, `loadImageElement`, `parseDataUrlToBlob`, the allowed protocols |
| `fishLook.ts` | `computePlaneSize`, `extractAlphaGrid`, `createFishTexture`, both body wave materials with their shader text, `createPuffyGeometry`, `buildFishRenderables`, `applyMaterialOpacity` |
| `splashLayer.ts` | class `SplashLayer`: `spawn`, `update`, `clear` (today `spawnSplash`, `syncSplashMeshes`, `updateSplashes`, `disposeSplash`, `clearSplashes`) |
| `nameTagLayer.ts` | class `NameTagLayer`: the texture pool, the tag state, `createNameTagMaterial`, `updateNameTags`, and making, freeing and restoring a tag |
| `stagePoses.ts` | `poseRotationY`, `exitRotationY`, `turnFromRotationY`, `computeEntryShowPlacement`, `easeShowPlacement`, `computeLeaveTargetX`, `applyActiveStagePose`, `applyLeavingStagePose` |
| `renderOrder.ts` | `updateRenderOrder` as a function of the two lists |
| `contextRecovery.ts` | freeing and rebuilding the animals after a lost graphics context (from `releaseLostContextResources` and `rebuildAfterContextRestore`) |

What back-01 made for the backdrop stays where it is, unless it sits in `scene.ts` and clearly belongs to one of these files.

**`scene.ts` keeps:** the class `DisplayScene` with its public methods, adding, removing and clearing animals, the frame loop, resizing, quality, and the test hook. It owns the lists of animals; the other files get what they need passed in.

- The new files never import from `scene.ts`, and there are no circles between them.
- A part gets exactly what it needs, never the whole `DisplayScene`.
- `scene.ts` has **at most 1,600 lines** at the end, and no new file more than 500. If that doesn't work without changing behavior, behavior wins: stop there, and the report says why.

## How to work
One file at a time, in the order of the table. After each: `npm run typecheck` and `npm test`. The classes and `contextRecovery.ts` come last, because they share the most.

## Acceptance criteria
1. All existing unit and browser tests pass, and the diff touches no existing test file.
2. The line limits above are kept.
3. A new unit test reads the imports: nothing in `src/display/scene/` imports `scene.ts`, and there is no circle.
4. New unit tests, only for what can now be tested without a graphics card: `parseDataUrlToBlob`, `computePlaneSize`, the three rotation functions, and `updateRenderOrder` (swimming, arriving, showing, leaving, with and without a name).
5. `npm run e2e:show` is run once before and once after; the report lists every difference.
6. `docs/code-map.md` names the new files, if it exists by then.
7. The report lists for every function where it went, and everything that isn't a plain move.

## Planner before the merge
- Reads the diff with moved lines marked (`git diff --color-moved=dimmed-zebra --color-moved-ws=allow-indentation-change`): whatever isn't a move is checked line by line.
- Frame time with 40 animals before and after, on the same Mac: at most 5 % slower.
- Textures and geometries after 10 times add and clear: as before. Lost graphics context: the animals come back, in the flat and the puffy look.
- Watches arriving, showing, joining, leaving and "clear all" once, with names.

## Out of scope
New features, a different frame loop, `ColoringCanvas.ts` and other long files, changes to `src/display/water/`.
