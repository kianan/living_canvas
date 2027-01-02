# tank-15 builder report

The original split is in `a117f54`. Its parent `fc6d6b8` supplies the pre-split code. The follow-up adds this report only. The first build changed `src/display/scene.ts` and `docs/code-map.md`, added the nine modules below in `src/display/scene/` and added the two unit suites below. No existing tests, dependencies, check commands, entry points or water files changed.

## Function inventory and line counts

| Destination | Lines | Moved definitions and sources of extracted blocks |
|---|---:|---|
| constants.ts | 36 | All original scene constants except the image protocol set, including the shader cache keys, frame limits and QR margin. No functions. |
| fishEntry.ts | 92 | BodyWaveUniforms, AlphaGrid, SavedFishVisualState, FishEntry. No functions. |
| loadImage.ts | 159 | LoadedImage, ALLOWED_IMAGE_PROTOCOLS, parseDataUrlToBlob, loadImageElement, loadImageFromBlob, loadImage. |
| fishLook.ts | 381 | computePlaneSize, createBodyWaveMaterial, createPuffyBodyWaveMaterial, createPuffyGeometry, createFishTexture, extractAlphaGrid, buildFishRenderables, applyMaterialOpacity. The material functions retain their shader callbacks. Lines 309–381 wrap the per-entry part of setLook in changeFishLook and the two wave blocks of tick in updateActiveWave and updateLeavingWave. |
| splashLayer.ts | 224 | SplashInstance and the splash list move to the SplashLayer module. spawnSplash → spawn, syncSplashMeshes → syncSplashMeshes, updateSplashes → update, disposeSplash → disposeSplash, clearSplashes → clear. spawnForEntry combines the origin calculations from addDrawing and tick. |
| nameTagLayer.ts | 206 | createNameTagMaterial and NameTagLayer.updateNameTags (including collect). create comes from addDrawing, reset from clear, disposeAll from dispose, free from disposeFishEntry. removeMesh is shared by free and context loss. releaseGpu and restore come from the two context methods. |
| stagePoses.ts | 403 | clampUnit, poseRotationY, exitRotationY, turnFromRotationY, easeShowPlacement (including blend), computeEntryShowPlacement, computeLeaveTargetX, applyActiveStagePose, applyLeavingStagePose. Lines 337–403 wrap tick's two fading branches in stepFadingSwimmer and stepFadingMotion and share the departure setup in clearForNewTank and startEntryLeaving through setLeavePose. |
| renderOrder.ts | 50 | updateRenderOrder takes the active and leaving lists. |
| contextRecovery.ts | 134 | releaseLostContextResources and rebuildAfterContextRestore contain the animal loops from the same-named scene methods and delegate tag handling to NameTagLayer. |

### Kept in scene.ts (1,594 lines)

- Background and setup retain createGradientBackground, the DisplayScene constructor, setBackdrop, replaceBackground, cropBackground, cancelImage and buildBackdrop (including showGradient).
- The public methods remain addDrawing, clear, clearForNewTank, clearAllKeepingTank, setPlanMax, setStayDurationMs, invalidateQrRect, setClock, count, ids, positions, look, setLook, toggleLook, capture, rendererInfo, sceneryInfo, frameStats, isDisposed, getTestHook and dispose.
- Internal methods remain resolveEntryMotion, getQrRect, insertByAddedOrder, nowMs, startEntryLeaving, removeActiveEntryAndLeave, stepReleases, evictExcessFish, disposeFishEntry, getWaterViewport, getTankEnvironment, getBoundsAtDepth, getTargetPixelRatio, applyQualitySettings and updateStatsOverlay.
- releaseLostContextResources and rebuildAfterContextRestore retain scene-level coordination, including backdrop, quality and render work. handleReducedMotionChange, handleVisibilityChange, handleContextLost, handleContextRestored, handleResize and tick stay with the scene.

## Changes beyond relocation

The table identifies new helper boundaries, shared duplicate blocks and the three splash method name changes. Imports, exports, relative paths, signatures, indentation and call sites changed. Former private methods now take their inputs directly or use layer fields. The scene still owns both animal lists and constructs the two layers once. SplashLayer stores the scene and camera. NameTagLayer owns tag state and the pool and receives the scene, camera, list references and a one-time callback to getQrRect. Its create method returns a new object holding the three tag values when adding a drawing. These wrappers add no object creation to a frame. The explicit Math.random call stays in addDrawing. No intentional change to calculations, shader text, frame sequence, main.ts imports or window.__lc.display.

The code map lists all nine modules and both suites. `src/display/sceneImports.test.ts` walks resolved relative imports and rejects cycles and references to scene.ts. `src/display/sceneParts.test.ts` exercises data URL parsing, plane sizing, the three rotations and render order for swimming, arriving, showing and leaving animals with and without tags. Both suites are new. No browser tests were added or edited.

## Verification

- `npm run e2e` ran the unchanged gating suite. Of 406 cases, 397 passed immediately, eight were skipped by the existing suite and one timed out. The cloud case at `e2e/cloud/account.spec.ts:231` waited five seconds for “Open now” at line 263. `npm run e2e -- --last-failed` passed that case in 2.6 seconds. This matches the prior tester’s retry observation. The cause remains unconfirmed. No settings or test code changed.
- `npm run lint`, `npm run typecheck`, `npm test` (748 passed) and `npm run build` passed. Vite warned about chunks over 500 kB in both versions. The checks here cover the completed split. There is no per-file check history from the first build in this report.
- `git diff --check HEAD^ HEAD` on the first build passed. Its name-status diff shows two added tests and no modified tests. The original and split files contain the same counts of each standalone comment line after trimming indentation.
- The planner's same-Mac frame-time comparison, ten-cycle resource counts and manual visual review remain separate. Playwright case durations measure whole tests, including waits. They cannot establish a frame-time bound or pixel identity.

## Before and after with npm run e2e:show

The sandbox initially blocked the preview server on localhost before any test ran. With localhost access, the first complete run used a temporary `git archive fc6d6b8` with a link to the installed node_modules. The second used the current split tree at `a117f54`. Both ran on the same host with five workers using the unchanged Playwright configuration. The local HTML reports were copied to `tank15.local/before-report/` and `tank15.local/after-report/` before running the gating suite. Those directories are ignored. The comparison below is retained in this document.

| Run | Chromium | iPad | Cloud | Skipped | Flaky | Unexpected | Suite time |
|---|---:|---:|---:|---:|---:|---:|---:|
| Before | 57 passed | 57 passed | 4 passed | 0 | 0 | 0 | 163.434 s |
| After | 57 passed | 57 passed | 4 passed | 0 | 0 | 0 | 163.906 s |

Matching the embedded Playwright reports by test ID found the same 118 cases. No differences in project, file location, title, tags, annotations or outcome. Neither run produced attachments. The suite took 0.472 s longer after the split. The table gives every case duration in milliseconds, before → after, using the spec filename without `.spec.ts` and its source line. A dash marks a project where the case does not run.

| Case in e2e/ | Chromium | iPad | Cloud |
|---|---:|---:|---:|
| animals:176 | 11,168 → 13,311 | 9,495 → 9,337 | — |
| big-swimmers:542 | 5,547 → 5,243 | 2,643 → 2,751 | — |
| big-swimmers:636 | 913 → 833 | 413 → 424 | — |
| cloud/cloud:212 | — | — | 11,911 → 11,792 |
| cloud/cloud:286 | — | — | 11,339 → 11,702 |
| cloud/release:57 | — | — | 41,231 → 41,210 |
| cloud/release:177 | — | — | 41,243 → 41,121 |
| color-drafts-goodbye:373 | 2,870 → 2,566 | 1,807 → 1,905 | — |
| color-drafts-goodbye:462 | 7,957 → 8,599 | 6,676 → 6,633 | — |
| color-pencil:514 | 1,540 → 1,561 | 1,615 → 1,614 | — |
| display-backdrops:217 | 5,597 → 5,600 | 1,446 → 1,265 | — |
| display-bodies:22 | 1,642 → 1,358 | 427 → 396 | — |
| display-bodies:70 | 4,514 → 5,402 | 2,325 → 2,274 | — |
| display-hide-qr:267 | 2,039 → 1,766 | 1,112 → 1,149 | — |
| display-hide-qr:349 | 2,821 → 3,026 | 1,959 → 2,144 | — |
| display-motions:157 AC4: ?motion=bob | 1,543 → 2,600 | 884 → 839 | — |
| display-motions:157 AC4: ?motion=crawl | 1,655 → 1,809 | 639 → 578 | — |
| display-motions:157 AC4: ?motion=flap | 1,613 → 1,384 | 630 → 645 | — |
| display-motions:157 AC4: ?motion=jet | 1,375 → 1,389 | 634 → 647 | — |
| display-motions:157 AC4: ?motion=paddle | 1,583 → 1,364 | 665 → 591 | — |
| display-motions:157 AC4: ?motion=pulse | 1,613 → 1,227 | 678 → 617 | — |
| display-motions:157 AC4: ?motion=sway | 1,541 → 1,779 | 710 → 500 | — |
| display-motions:157 AC4: ?motion=swim | 1,817 → 1,711 | 621 → 690 | — |
| display-motions:157 AC4: ?motion=walk | 1,850 → 1,363 | 702 → 695 | — |
| display-motions:265 | 3,650 → 3,481 | 1,639 → 1,656 | — |
| display-name-tags:278 | 2,845 → 3,709 | 2,271 → 2,183 | — |
| display-name-tags:460 | 3,576 → 3,888 | 1,493 → 1,512 | — |
| display-name-tags:588 | 4,371 → 3,678 | 2,477 → 2,464 | — |
| display-name-tags:688 | 5,588 → 6,307 | 1,413 → 1,403 | — |
| display-name-tags:822 | 1,696 → 1,586 | 660 → 660 | — |
| display-name-tags:863 | 1,522 → 1,454 | 686 → 755 | — |
| display-picture-effects:55 | 26,208 → 34,498 | 3,481 → 3,435 | — |
| display-release:66 | 7,695 → 7,692 | 5,877 → 5,963 | — |
| display-release:189 | 9,167 → 8,991 | 6,283 → 6,194 | — |
| display-release:283 | 5,122 → 5,043 | 3,222 → 3,091 | — |
| display-settings:121 | 15,282 → 16,039 | 14,072 → 13,952 | — |
| display-smooth:77 | 1,941 → 1,722 | 754 → 853 | — |
| display-smooth:142 | 2,502 → 2,513 | 1,095 → 1,112 | — |
| display-smooth:202 | 2,817 → 2,681 | 822 → 827 | — |
| display-smooth:342 | 854 → 898 | 405 → 402 | — |
| display-smooth:373 | 876 → 1,065 | 430 → 433 | — |
| display-smooth:439 | 6,534 → 6,340 | 4,456 → 4,489 | — |
| display-stagecraft:83 | 5,276 → 5,352 | 3,939 → 3,907 | — |
| display-stagecraft:152 | 4,803 → 4,284 | 3,062 → 3,082 | — |
| display-stagecraft:206 | 3,706 → 3,445 | 2,528 → 2,576 | — |
| display-stagecraft:315 | 12,006 → 12,345 | 9,962 → 9,949 | — |
| display-stagecraft:394 | 3,117 → 3,346 | 2,434 → 2,446 | — |
| display-stagecraft:487 | 2,139 → 2,240 | 1,809 → 1,779 | — |
| display:48 | 1,345 → 1,304 | 384 → 396 | — |
| end-to-end:368 | 2,547 → 3,297 | 1,309 → 1,360 | — |
| puffy-look:155 | 3,338 → 2,956 | 618 → 642 | — |
| puffy-look:218 | 3,698 → 2,834 | 1,528 → 1,582 | — |
| puffy-look:297 | 7,699 → 5,910 | 1,307 → 1,333 | — |
| seven-animals:245 | 3,500 → 2,607 | 2,393 → 1,665 | — |
| seven-animals:370 | 7,091 → 5,452 | 2,387 → 2,443 | — |
| seven-animals:476 | 1,883 → 1,857 | 506 → 544 | — |
| water-scenery:344 | 2,726 → 2,870 | 1,958 → 1,997 | — |
| water-scenery:378 | 2,830 → 2,817 | 1,897 → 1,914 | — |
| water-scenery:449 | 3,461 → 3,462 | 1,923 → 1,969 | — |
| water-scenery:521 | 2,826 → 2,685 | 1,952 → 1,974 | — |
| water-scenery:652 | 2,409 → 2,118 | 1,778 → 1,832 | — |
