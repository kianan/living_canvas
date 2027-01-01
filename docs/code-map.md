# Code map

Which file to open for what. Read this before searching. Next to most files is a test with the same name (`x.test.ts`); browser tests are in `e2e/`.
A unit test checks that every path here exists. If you add, move or split a file, change this page in the same ticket.

Home page and aquarium illustration in `index.html`, tested in `src/home.test.ts` and `e2e/home.spec.ts`.

Privacy page in `privacy/index.html` and home privacy link tested in `e2e/privacy.spec.ts`.

## Coloring page (iPad), `src/color/`
| To change… | Open |
|---|---|
| Start-up, wiring, switching animals | `src/color/main.ts` |
| Painting: brush, fill, eraser, undo, export of the PNG | `src/color/canvas/ColoringCanvas.ts`; its math: `src/color/canvas/regions.ts` (fill), `src/color/canvas/history.ts` (undo), `src/color/canvas/pointerPolicy.ts` (pencil, palm) |
| Colors, brush sizes, tool buttons, icons | `src/color/toolbar.ts`, `src/color/icons.ts` |
| Choosing an animal, "Surprise me" | `src/color/fishChooser.ts`, `src/color/surprise.ts` |
| Types and cached tank plans | `src/color/availableTypes.ts`, `src/color/availableTypes.test.ts`, `e2e/cloud/color-types.spec.ts` |
| Unfinished pictures kept on the iPad | `src/color/drafts.ts` |
| Name on the drawing | `src/color/nameTag.ts`, `src/color/nameSuggestions.ts`; the rules: `src/shared/animalName.ts`, `src/shared/blockedNames.ts` |
| Sending, and the message after it | `src/color/sendFlow.ts`, `src/color/sentMessage.ts` |

## Big screen, `src/display/`
| To change… | Open |
|---|---|
| Start-up, wiring, keyboard keys, QR code | `src/display/main.ts` |
| Aquarium photo, caption and download | `src/display/photo.ts`, `src/display/photo.test.ts`, `e2e/display-photo.spec.ts` |
| Three.js scene, adding and removing animals, frame loop, resizing, quality and test hook | `src/display/scene.ts` |
| Scene constants and animal state | `src/display/scene/constants.ts`, `src/display/scene/fishEntry.ts` |
| Drawing image loading and data URLs | `src/display/scene/loadImage.ts` |
| Flat and puffy meshes, textures, shaders and opacity | `src/display/scene/fishLook.ts` |
| Stage poses, turning and draw order | `src/display/scene/stagePoses.ts`, `src/display/scene/renderOrder.ts` |
| Splash meshes and name tag rendering | `src/display/scene/splashLayer.ts`, `src/display/scene/nameTagLayer.ts` |
| Animal resources after graphics context loss | `src/display/scene/contextRecovery.ts` |
| Scene import rules and graphics-free helper tests | `src/display/sceneImports.test.ts`, `src/display/sceneParts.test.ts` |
| Which drawings are in the tank, asking the server | `src/display/tankSync.ts` |
| Where animals swim, distance to each other and to the QR code | `src/display/tankMotion.ts`; turning: `src/display/turn.ts` |
| How one kind moves (swim, crawl, jet, …) | `src/display/motions/index.ts` and one file per kind beside it |
| Tail wag, puffy look | `src/display/bodyWave.ts`, `src/display/puffyShape.ts` |
| The big entrance, joining, leaving; splash | `src/display/stagecraft.ts`, `src/display/splash.ts` |
| How long animals stay, who leaves first | `src/display/release.ts`, `src/display/releasedStore.ts` |
| Names under the animals | `src/display/nameTag.ts` (where), `src/display/nameTagTexture.ts` (drawing) |
| Backdrops: list and storage, the panel | `src/display/backdrop.ts`, `src/display/backdropPanel.ts`; pictures and colors: `public/themes/aquarium/theme.json` |
| Moving scenery: rays, bubbles, floor, seaweed | `src/display/water/index.ts`; one file per effect plus `…Math.ts`; names, colors, sizes: `src/display/water/types.ts` |
| Painted backdrop effects | `src/display/water/drift.ts`, `src/display/water/twinkle.ts`, `src/display/water/glow.ts` and their adjacent `…Math.ts` files. Shared renderer in `src/display/water/softSpots.ts`. Tests in `src/display/water/pictureEffects.test.ts` and `e2e/display-picture-effects.spec.ts` |
| Settings: the menu, the saved values, when the round buttons show | `src/display/settingsMenu.ts`, `src/display/settings.ts`, `src/display/settingsVisibility.ts` |
| My aquariums and claiming | `src/display/account.ts`, `src/display/registerTank.ts`, `src/display/claim.test.ts`, `e2e/cloud/aquariums.spec.ts` |
| Google sign-in and loading state | `src/display/accountLoading.ts`, `src/display/account.ts`, `src/display/showSignIn.ts` |
| Opening an aquarium by its link, "Protect" | `src/display/openByLink.ts` |
| Speed: quality steps, picture sizes | `src/display/quality.ts`, `src/display/textureScale.ts` |

## Server, `api/` and `server/`
`api/*.ts` only connect a route to its handler; the work is in `server/`.
| To change… | Open |
|---|---|
| Storing and listing drawings, limits of 100 and 500 | `server/drawingsHandler.ts`, `server/supabaseStore.ts`; deletion policy: `server/membershipStore.ts`; cloud tests: `e2e/cloud/cloud.spec.ts`; checking the PNG: `server/png.ts` |
| Tanks, accounts, plans | `server/tankHandler.ts`, `server/meHandler.ts`, `server/plans.ts`, `server/membershipStore.ts`; tables: `supabase/membership-1-tables.sql` |
| Claim tests and assigning an older aquarium | `server/claim.test.ts`, `supabase/set-owner.sql` |
| The "look now" message | `server/supabaseNotifier.ts` |
| Deleting old drawings (paused) | `server/cleanup.ts` |
| The pretend server for browser tests | `server/fakeApi.ts`, `server/memoryStore.ts` |

## Both sides, `src/shared/`
| To change… | Open |
|---|---|
| Shape of `theme.json`, drawings, templates | `src/shared/types.ts` |
| Tank ids | `src/shared/session.ts` |
| Password manager hints for both name fields | `src/shared/noPasswordManager.ts`, `src/shared/noPasswordManager.test.ts` |
| Sending and receiving: cloud, local, Realtime | `src/shared/transport.ts`, `src/shared/transports/cloud.ts`, `src/shared/transports/local.ts`, `src/shared/transports/liveSignal.ts` |
| `window.__lc` for browser tests | `src/shared/testHooks.ts` |

A new animal: `public/themes/aquarium/templates/` (SVG and JSON) and its id in `public/themes/aquarium/theme.json`.

Account deletion and preview: `server/deleteAccount.ts`, `server/deleteAccount.test.ts`, `server/meHandler.ts`, `src/shared/me.ts`, `src/display/deleteData.ts`, `e2e/cloud/delete-data.spec.ts` and `e2e/delete-privacy.spec.ts`.
