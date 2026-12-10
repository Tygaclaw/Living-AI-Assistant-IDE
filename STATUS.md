# STATUS

## Current phase
**Face Lab picture-keyframe pilot (2026-12-04), awaiting review.** The user finished Checkpoint 2 and requested that all future animation use supplied pictures rather than stretching a single photo. Keep the approved neutral dot portrait. Do not start lip-sync, eight modes, or code tracking until the user approves the new tests.

### Picture library — done
- Found five matching sheets: Controls (1), Modes (2), unlabeled Extras (3), Mouth (`sheet1.png`, Sheet 4), and Eyes (`sheet2.png`, Sheet 5). The numbered head-angle Sheet 6 was not found. The base is the already approved portrait. The viewer-relative labels and source crop positions are in `assets/poses/poses.json`; Sheet 2’s second roll points viewer-left despite its caption, and Sheet 3 row 2 column 3 is a viewer-left wink with a viewer-right roll.
- `scripts/slice-face-poses.py` saves 84 native-size crops with captions removed, a complete name index, and a labeled Sheet 3. `scripts/prepare-face-poses.py` uses already-installed local computer-vision tools to find stable points and report alignment, normalize exposure, register active features, and bake preview data. These are approximate offline fits on this portrait, not production-quality landmark detection. Angled heads have stable-point records but no approved contour fit. Nothing was installed or uploaded; there is no runtime detection or network connection.
- Face Lab’s **Photo pose controls** use real local patches for lids, brows, and mouth. Shape and texture use the same intermediate mesh before the unchanged fixed, size-based dot grid. Gaze uses an iris/pupil detail layer cut from the base and clipped to a photographed opening, with motion limits measured from the eight gaze pictures; eyelid photos cover it during blinks. Expression photos do not replace background, shoulders, or hair.
- Source dropdown and comparison, local PNG buttons for all four tests, and preview settings for motion amount, calm motion, quality, and optional blinks. On **SAMSUNG**, all 23 supported control poses had zero uncovered cells; the Match report has 84 crops plus base, the Combo report has 10 poses, and the Midpoint report has 25 available of 33 rows. Five-second stillness: **0 changed pixels** in both the approved still (333 samples) and the photo rig at rest (307 samples). All 48 automated tests, renderer types, and the production build passed. These checks do not automatically certify visual likeness or absence of blur.

### One-click Face Lab QA
- The opening screen’s **Run all Face Lab tests** button exercises the enabled controls, checks Reset and grid coverage, generates the Match/Midpoint/Combo PNG reports, and compares both the approved still portrait and rig pixel-for-pixel for five seconds. The automated captures check that each available midpoint and combo covers the dot grid. It exports `reports/face-lab/poses/face-lab-automated-test.json` with measurements and separately listed missing-source rows. No visual approval is inferred or recorded.

### Picture library — next and known gaps
1. From `E:\studio`, run `npm.cmd run face:lab -- --display=SAMSUNG`. Click **Run all Face Lab tests** once and leave the window visible until it finishes. **Photo pose controls** and the four individual PNG buttons remain available for manual inspection. `npm.cmd run face:lab -- --poses-check --display=SAMSUNG` drives the same button and verifies the files landed on disk.
2. Review `reports/face-lab/poses/sliced-index.png`, `sheet-3-labeled.png`, `alignment.md`, the two midpoint pages, and the combo and stillness PNGs. The match test checks each source crop’s dot version; it is not an exact driven-pose comparison. Watch downward glances and in-between lids and brows for softness; the iris catchlight follows the cutout rather than being independently stabilized.
3. No head turn, nod, roll, breathing, or delayed hair movement is enabled; observed angle sources are comparison-only pending reference coverage. Eight midpoint rows are unavailable (six head directions and two indistinct tongue positions). Narrow I has no distinct active source. The replacement prompts are in `FACE-POSE-NOTES.md`. The in-chat Studio character, automatic modes, lip-sync, and code tracking are unchanged.

### Face rebuild — Phase 2 done
- Ran a one-time, photo-specific landmark detector with the already-installed Pillow. It starts from an approximate guide and fits contours to nearby image edges; it locates the iris centers using local contrast. Saved the landmarks, photo checksum, nine named regions, 642 vertices, and 1,192 triangles in `assets/face/face-lab-rig.json`. The model downloaded during exploration was not used, and nothing was installed. The app reads the saved mesh; it does not run detection.
- The fixed-dot renderer now has a manual preview path: it deforms the photo with a shared triangle mesh and then samples that image onto the same fixed grid. A padded pinned outline preserves coverage, and a guard limits extreme mixed poses before triangles fold. One `FaceState` drives the eased pose. Face Lab has sliders for all required values, plus a separate selector and lift slider for testing each region independently.
- On **SAMSUNG**, the automated Electron check drove 42 poses through the UI with zero uncovered dot cells. Reset restored the neutral result, and the Phase 1 five-second stillness test still measured zero changed pixels. All 44 automated tests, the renderer type check, and the production build passed. See `reports/face-lab/rig-neutral.png`, `rig-posed.png`, and `rig-checks.json`.

### Face rebuild — next
1. From `E:\studio`, run `npm.cmd run face:lab -- --display=SAMSUNG`. Click **Rig controls**, then **Eyes & mouth**. Drag the eyelid, gaze, brow, and mouth controls and press **Reset** between features.
2. Use **Full portrait** for head and shoulder movement. Expand **Test individual mesh regions**, pick a region, and drag its slider. Let the pose settle, then click **Check mesh**; it should report no holes. `npm.cmd run face:lab -- --rig-check --display=SAMSUNG` reruns the automated rig check and saves screenshots.
3. Stop at Checkpoint 2 for approval. On approval, start Phase 3: build eye layers and implement real gaze and blinking.

### Face rebuild — known limits
- The eyelid and mouth sliders move existing photo pixels; fully occluding lids, separate iris layers, actual mouth interiors, and automatic motion are not part of this checkpoint. The screen target is a manual gaze preview, not connected to the code panel.
- The existing in-chat face and its controls are unchanged. In-chat sizing and animation performance are not yet verified. The reference itself cuts off the outer shoulders; the lab does not invent missing pixels.

### Face rebuild — Phase 1 (approved)
- Reviewed the latest 54.77-second recording and the active renderer before changing files. The live engine feeds time-varying noise into a two-level Bayer threshold; low on-screen sampling and very early highlight clipping make the resulting changes and flat areas obvious. The live crop covers only 648 × 810 pixels of a 1024 × 1536 asset, cutting off most of the hair and shoulders. The mouth warp reuses a stretched closed-lip seam, not an inner mouth; mode changes rely on small warps and sometimes a light sweep.
- Built a separate Electron Face Lab using the exact supplied 896 × 1344 photo. It shows the whole source beside a fixed-dot version with padding and an eyes-and-mouth close-up. The static sprite uses size and brightness instead of binary dither, has no animation or per-frame rendering, and uses gentle local contrast and a separate directional tone treatment for hair. The eyes, brows, lips and flyaways come entirely from the photo.
- Windows Face Lab check: 336 × 504 fixed grid, 83,064 lit dots, 243 rendered dot-strength levels. Coverage from manually measured photo features: 34 dots per eye, 13 and 14 across the irises, 62 across the mouth. The 1344 × 2016 portrait framebuffer showed **0 changed pixels** over 5 seconds (178 sampled frames on the final run). `npm test`: 38/38; production build and renderer type check passed.
- Screenshots: `reports/face-lab/portrait.png` and `reports/face-lab/details.png`. Measurements: `reports/face-lab/checks.json`.

## Done
- Read the complete build specification (all 603 lines).
- Reviewed both screen recordings frame by frame at regular intervals and checked key frames with text recognition.
- Confirmed Node.js v22.16.0, npm v10.9.2 and Git v2.47.3 in the available build workspace.
- Created the Electron, React, TypeScript and Vite project structure.
- Added the central settings registry with 108 declared settings across the harness, models, memory, voice, face, calm, safety, tasks and accounts.
- Added validated settings persistence using temporary-file writes and atomic rename.
- Added five automated tests; all five pass in this workspace.
- Added the starter settings.json, application log and Git repository.

## How to run it
After installing dependencies: `npm run dev`

## Decisions
- 2026-12-01: Use Electron, React, TypeScript and Vite as specified in the project plan.
- 2026-12-01: Use Node's built-in test runner instead of adding Vitest, keeping the test setup dependency-light.
- 2026-12-01: Keep runtime settings in the app's user-data folder so installed app updates do not overwrite them; the project root `settings.json` is the starter configuration.
- 2026-12-01: Build in the available Linux workspace first; move the project to `E:\Studio` on the Windows PC for native Windows testing.
- 2026-12-01: Keep Phase 0 free of paid services and API keys.

## Known problems
- npm dependency installation could not complete in this workspace because DNS lookup for registry.npmjs.org failed (EAI_AGAIN).
- Electron and Vite dependencies are therefore not installed here; the desktop window and production build have not yet been launched or verified.
- The available build workspace is Linux, not the target Windows 11 PC. Native Windows launch and packaging have not yet been tested.
- The recordings contain audio tracks, but speech transcription was unavailable in this workspace. The visual UI, visible text and interaction states were reviewed.

## Settings and keys
- Providers configured: none.
- API keys configured: none.
- Registry entries: 80; settings are grouped by feature and support App, Project, Model or Task scope where specified.

## Next steps
1. User checks step 2.1 (dot look) in the app and in eports/face/index.png, then answers the character question for step 2.2.

## Windows validation update (2026-12-01)

- User installed dependencies successfully on Windows with Node 24.19.0 and npm 11.17.0.
- All five Node test-runner tests passed on Windows.
- First Windows `npm run dev` reached Vite, then the TypeScript main-process build failed with TS5097 because `settings-store.ts` intentionally imports `registry.ts` with a `.ts` extension for direct Node test execution.
- Fixed `tsconfig.main.json` by enabling `allowImportingTsExtensions` and `rewriteRelativeImportExtensions`. TypeScript 5.9 rewrites relative `.ts` imports to `.js` in emitted output, preserving Node test imports and making compiled Electron main-process imports valid.
- Re-ran the five tests in the development workspace after the config change: 5/5 passed. A full Electron build still needs confirmation on the user's Windows installation.

## Phase 0 checkpoint (2026-12-01)

- **Passed on the user's Windows 11 PC:** dependencies installed, all five automated tests passed, `npm run dev` launched the Electron window, and the TypeScript + Vite production build completed successfully.
- The user explicitly confirmed: "THE APP OPENED".
- Phase 0 is complete. The earlier Linux-workspace dependency limitation is superseded by the successful Windows validation above.

## Phase 1: App shell and calm look

### Implemented
- Added a custom frameless title bar with minimize, maximize/restore and close controls.
- Added a restrained dark blue-gray shell with a soft teal outline and centralized renderer theme tokens in `src/renderer/theme.ts`.
- Added the minimal first-run layout: character placeholder, welcoming copy, and bottom composer. The task sidebar stays hidden until opened.
- Added a task sidebar toggle and New task affordance with an empty-state message.
- Added typed-message bubbles. Sending a message appends it locally; there is deliberately no AI/model response yet.
- Added the model status label and microphone affordance (voice capture is not connected in this phase).
- Added responsive layouts for compact, narrow and short windows, plus reduced-motion CSS handling.
- Added safe preload IPC for window controls and persisted normal window bounds in the Electron user-data folder.

### Validation in this workspace
- The five existing Phase 0 tests pass.
- A production build cannot be run in this Linux workspace because Electron and Node type packages are not installed here; the user has already installed dependencies on Windows, so Phase 1's full build and visual checkpoint must be run there.

### Phase 1 checkpoint — waiting for user test
1. Run `npm run dev` and confirm the redesigned window opens without a build error.
2. Confirm the initial view shows the face area, welcome/chat area and bottom composer, with the task sidebar hidden.
3. Type a message and press Enter; confirm it appears as a user bubble and the input clears. Confirm Shift+Enter inserts a new line.
4. Open and close the task sidebar using the top-left menu icon.
5. Resize the window to a small size, a medium size and maximized; confirm the layout remains usable.
6. Close and reopen the app; confirm the last normal window size is restored.

No AI reply, model connection, live microphone capture or animated character is expected yet; those belong to later phases.


## Phase 1 visual refinement (2026-12-02)

- User confirmed the app opens and the Phase 1 interactions appear to work, then reported that the character looked compressed/squashed after sending a message and at some window sizes.
- Inspected the supplied screenshot: the face is shown in the chat state above a user message; the current stylesheet was scaling the chat-state face and also applying a separate short-window transform, creating inconsistent sizing across window geometries.
- Removed the chat-state scale transform. The face now keeps a square aspect ratio and does not flex-shrink when messages are added.
- Added a responsive face-size token in the central theme, based on viewport width/height, so the face scales uniformly rather than being distorted.
- Chat content now retains its natural height and can scroll within the conversation area instead of compressing its children.
- Added a regression test asserting a 1:1 face aspect ratio, no chat-state scale transform, and use of the responsive theme token.
- Validation in this workspace: 6/6 tests pass; `node --check scripts/dev.mjs` passes. Windows Electron visual retest is still required.


## Phase 1 character consistency refinement (2026-12-02)

- User reported that the eyes, mouth and other facial details appeared to change proportions at different window sizes, even after the face stayed circular.
- Root cause: the orb was responsive, but eyes and mouth were CSS elements with fixed pixel dimensions. Their proportions therefore changed relative to the orb as it resized.
- Replaced the independently-sized CSS facial elements with one SVG character drawing using a fixed `viewBox="0 0 200 200"` and `preserveAspectRatio="xMidYMid meet"`. The head, shading, dot pattern, brows, eyes, nose and mouth now share one coordinate system and scale together.
- The SVG scales as one square object; its internal geometry does not change at different window sizes.
- Added a regression test for the fixed SVG coordinate system and feature geometry.
- Validation in this workspace: 7/7 tests pass. `npm run build` could not run here because this Linux workspace has no installed `electron` or `@types/node` packages; the user has a working dependency installation on Windows and should run the build there.
- Next: user visually checks the face at small, medium and maximized window sizes, with and without chat messages. Phase 2 remains blocked until the user approves the face proportions.


## Phase 1 checkpoint (2026-12-02)

- User visually reviewed the face at maximized, medium and compact window sizes, with and without chat messages. The face kept its proportions and the user accepted the placeholder character for now.
- Phase 1 is accepted. The placeholder is replaced in Phase 2 by a code-drawn grayscale face that is dithered into dots.

## Phase 2: The living face (2026-12-02)

### Implemented
- Replaced the static SVG placeholder with a code-drawn grayscale character rendered to a canvas and converted into an off-white dot portrait using a 4×4 Bayer ordered-dither pattern. The character remains an original replaceable design; `assets/face/mouth-mask.svg` is kept separate for future artwork/mouth-mask work.
- Added gentle breathing, random blinks using the configured 3–6 second interval, small state-driven glances, and a subtle shimmer. Animation is capped by the registered face animation FPS setting (default 60).
- Added all eight face states and their status labels: Ready, Listening, Thinking, Working, Speaking, Needs you, Done and Hit a problem.
- Added a hidden face debug panel. Press Alt+Shift+D to show or hide it; it contains one button per state.
- Added a generated test tone with Web Audio analysis. The mouth maps measured loudness to four smoothly changing mouth poses and returns to closed when the tone stops.
- Added face settings to the central registry for animation speed, dot size, blink timing, glance amount, shimmer, test tone pitch/volume and mouth threshold.
- Kept the canvas at a fixed square resolution so facial geometry remains consistent as the window changes size.

### Validation in this workspace
- `npm test`: 7/7 tests pass, including registry coverage, configurable limits, all eight states, ordered dithering, hidden debug shortcut and mouth analyser presence.
- `npm run build` could not complete in this Linux workspace because its local dependency folder is absent (`TS2688` for Electron and Node type definitions). The user must run the production build on Windows, where dependencies were installed successfully in Phase 0.

### Phase 2 checkpoint — waiting for user test
1. Run `npm install`, `npm test` and `npm run dev` on Windows.
2. Press Alt+Shift+D. Confirm the hidden Face preview panel appears.
3. Click each of the eight state buttons. Confirm the face changes subtly and the status label matches the selected state.
4. Click Play mouth-sync test. Confirm the face mouth opens and closes with the tone. Click Stop test sound; confirm the mouth closes promptly and the face returns to Ready.
5. Leave the face idle for at least 15 seconds. Confirm it gently breathes, blinks occasionally and makes tiny glances.
6. Resize the window while the face is animating. Confirm the dot pattern and facial proportions remain stable and the animation does not visibly stutter.

The real microphone, real voice audio and AI-driven state changes are not connected yet; those belong to later phases.


## Phase 2 hotfix — 2026-12-02
- Fixed the renderer face component's relative import to the shared settings registry (`../../main/settings/registry`). The previous path climbed one directory too far and Vite could not resolve it on Windows.
- Added a regression test that resolves the face component's registry import against the actual project tree.
- User workflow remains unchanged: overlay the updated project files onto `E:\studio`, then run `npm run dev`. No clean install is required for this source-only correction.

## Phase 2 character redesign — source-reference correction (2026-12-02)

- The user correctly identified that the first living-face implementation incorrectly evolved the Phase 1 orb placeholder rather than following the master guide and Katana references.
- Re-opened and reviewed the complete master build guide, especially `The dot character` and `Phase 2: The living face`, and re-examined both original MP4 recordings at multiple timestamps.
- Source-derived visual findings: Katana's character is a monochrome, high-contrast, head-and-shoulders portrait with visible hair silhouette and human facial features. It is not a spherical orb, glowing ball, or detached floating emoji. The face is presented as a dithered photographic/illustrative portrait on the dark background, with a small status label beneath it. The same portrait treatment appears in both recordings.
- Master-guide constraints retained: create an original friendly, calm, human-like character; do not copy Katana's face or artwork; keep the grayscale portrait replaceable under `assets/face/`; use ordered Bayer dithering; retain a separate mouth mask; keep all eight states, blinking, breathing, glances, shimmer, 60 FPS default, and audio-driven mouth movement.
- Replaced the orb drawing with a newly generated original monochrome portrait asset at `assets/face/katana-inspired-original.png`. It is an original stylized character design, not a frame or trace of the Katana recordings. It is grayscale and is converted to off-white dots by the renderer's Bayer dither pass.
- Rebuilt the face renderer around the portrait asset. Removed the circular orb mask and spherical head construction. Added the separate SVG mouth mask to constrain audio-driven mouth opening; blink overlays use the portrait's eye positions; breathing and small state-driven lean/glance effects act on the portrait as one composition.
- Changed the default dot size from 3 to 2 for a finer portrait grain. The setting remains user-adjustable in the central registry.
- Updated regression coverage to assert that the replaceable portrait asset and separate mouth mask exist, that the renderer loads them, and that the placeholder orb styling is no longer used.
- Validation in this workspace: `npm test` passes 8/8. TypeScript `transpileModule` syntax check for `FaceCharacter.tsx` reports zero diagnostics. A full Electron/Vite build has not been run here because this workspace has no installed project dependencies; Windows visual validation is required.
- User workflow remains source-file replacement followed by `npm run dev`; no new package or dependency was added.

### Phase 2 character redesign checkpoint — waiting for user approval
1. Overlay the updated project files onto `E:\studio`.
2. Run `npm run dev` (no `npm install` is needed; no dependency changed).
3. Confirm the character is now a portrait with a hair/shoulder silhouette, not a circular orb.
4. Press Alt+Shift+D and test all eight states.
5. Test the mouth-sync tone and confirm the mouth opens in the lower face, then closes after stopping.
6. Resize the window and confirm the same portrait remains intact and the dot pattern scales with it.

Phase 2 remains open until the user approves the character and the Windows visual test passes.

## Phase 0/1 audit and Phase 2 renderer update — 2026-12-01

### Reference and archive review
- Read the complete 603-line Markdown master prompt. Inspected the supplied ZIP in a separate extraction folder and reviewed its project files, tests, settings, assets and STATUS.md.
- Sampled the October 28 recording (38.8 seconds) and November 24 recording (22.2 seconds) at regular three-second intervals. The visual reference is a centered, human-like head-and-shoulders portrait made of ordered monochrome dots, with a small state label. The recordings were reviewed visually; no audio transcription was used.
- Kept the existing original portrait asset and accepted Phase 1 shell. No Katana artwork was copied.

### Phase 0/1 audit
- Confirmed Electron context isolation, sandboxing, disabled renderer Node integration, narrow preload methods, loopback-only Vite and user-data settings storage. The accepted app shell and interactions were left intact.
- Fixed one startup stability issue: malformed or non-object settings JSON previously made startup fail. The original damaged file is now preserved beside the settings file with a `.corrupt-<timestamp>` suffix, defaults are restored, and the warning is written to the application log. Regression tests cover invalid JSON and `null`.
- Deferred latent concurrent settings-write races until settings writes are exposed to concurrent UI/background tasks. Sender/origin checks and a restrictive CSP should be added before privileged IPC or external content is introduced. Existing Phase 1 theme tokens are not being broadly refactored, to avoid redesigning accepted work.

### Phase 2 implementation
- Changed the portrait renderer to sample averaged grayscale cells through a fixed Bayer matrix and apply a configurable gamma and maximum dot coverage. The dithered portrait is cached; its dot positions are not recalculated for shimmer or every animation frame.
- Kept breathing, shimmer and state glows on compositor-driven CSS animations. Eye/brow expressions are separate local overlays and are cached between changes. The canvas loop sleeps when the face is idle, then runs for blinks, state glances or audio.
- Added distinct eye/brow behaviors for all eight states. The debug panel now sits at the upper-right so all eight controls remain visible without covering the face.
- Aligned the separate mouth mask and audio-driven mouth opening at the portrait's mouth center (130, 139). Added four blended mouth poses and registered audio floor/gain, attack/release, pose levels and motion timings.
- Reduced-motion preference now disables CSS breathing, shimmer and glow movement and stops idle canvas animation. Mouth movement remains available while audio is playing.
- Added the face-rendering utility and tests for state differences, stable Bayer thresholds, audio mapping, four mouth poses and release timing. No dependency was added.

### Validation and remaining checkpoint
- `npm test`: **14/14 passed**. `npm run build`: **passed**.
- Visible Electron renderer smoke test clicked all eight states, played/stopped the test tone, and confirmed the mouth returned to its closed image within the 100 ms check. The active face loop measured **60 renders/second** (mean interval about 16.7 ms); idle produced **zero canvas redraws** during a one-second sample after settling.
- Responsive renderer smoke test kept the canvas square at compact, medium and maximized sizes: approximately 140×140, 200×200 and 260×260 CSS pixels. Reduced-motion emulation reported `prefers-reduced-motion: reduce` and both portrait and canvas CSS animations as `none`.
- The production renderer was exercised in an Electron window; the user still needs to run `npm run dev` on the target Windows installation and visually approve the portrait, expressions and tone by ear/eye. Real microphone and voice audio remain later-phase work.
- Existing uncommitted files and the existing untracked `package-lock.json` were preserved. No clean install, dependency change, ZIP replacement or Phase 3 work was performed.

### Next step
1. User tests and approves Phase 2 on Windows. Do not begin Phase 3 until approval.


## Phase 2 redo (2026-12-01)

### Status of the first attempt: REJECTED
The user looked at the first Phase 2 face and rejected it. Checked against frames from the reference videos (R1 close-up, R2 in-app) and the recording of our own attempt (P1):
- Dim grey dots that read as a faint mask, not a bright off-white picture.
- About 128 tiny columns on a 256 px square: looked like grain or static. Katana uses about 64 chunky columns in a 4:5 portrait.
- Eyes only 3-4 dots wide, so no eye detail could exist.
- Expressions were curved strokes, ellipses and dots drawn on top of the dithered picture. They looked pasted on.
- States looked almost the same; idle froze (zero redraws) between blinks.
- Checks measured frame rate and canvas shape, never compared the picture with the reference.
- Uppercase letter-spaced label and a big soft glow; Katana has a small sentence-case label with a teal dot and no glow.

### Plan
Three layers, built in steps 2.1 to 2.6, each with a checkpoint: the Dot Engine (GPU), the Face Pack (the character's own pictures with a manifest, builder and Doctor screen), and the Rig (springs, blinks, saccades, mouth sync). No shape is ever drawn on the face; every expression comes from real picture data.

### Step 0 and step 2.1: done
- Extracted reference frames into `reference/` (git-ignored, never packaged). Viewed R1, R2 and P1 frames.
- Removed all drawn-shape overlay code (eyes, brows, smile, mouth ellipse, glow halo).
- Added `npm run face:report`: builds the app, renders the face in a hidden window with simulated time, and saves `reports/face/index.png` (contact sheet next to reference crops) plus `reports/face/checks.json`.
- New WebGL2 dot engine (`src/renderer/face/dot-engine.ts`, shaders in `src/renderer/face/shaders/*.glsl`): average picture to grid (4x4 samples per cell) -> cell-scale sharpen with extra eye/lip detail -> tone curve -> fade-in and light sweep -> time smoothing -> one ordered Bayer dither with slow shimmer -> rounded off-white dots on a transparent background. A 2D canvas fallback uses the same math from `src/shared/face-dots.ts`.
- Default grid 64 x 80, 4 device pixels per dot at 100% scale (256 x 320 px), pitch snapped to whole pixels.
- Fade-in from black over 1 s, then one soft diagonal light sweep. The loop never stops; it drops to `face.idleFps` (30) at rest.
- Face Pack folder `assets/face/pack/` with `manifest.json`. The old 512x512 picture moved there as `standin-base.png` (stand-in only, cropped to 4:5).
- Katana-style label: small sentence case with a teal dot; "Working · 3s" counts seconds. No glow.
- 27 new settings in the registry (dot columns, spacing, fill, roundness, levels, tone, sharpen, smoothing, shimmer, idle fps, fade-in, sweep, renderer choice, pack folder). Removed settings that no longer apply (old dot size, dither gamma/coverage, breathing distance/scale, glance amount/time, shimmer period).
- Tests: 26/26 pass (`npm test`), including the "no drawn shapes" scan, Bayer permutation, stable thresholds, gradient density, manifest validity and gate wording. Two old tests that required the rejected design (for example the drawn mouth `ellipse(130, 139`) were replaced by tests for the new design. Renderer type check passes.

### What the report showed (stand-in picture)
- PASS: lit dots 100% of off-white; forehead/cheek highlights 79-100% dots on; each eye 10.8 x 6 dots; mouth 11.2 dots wide; no sudden jumps.
- FAIL: idle stability. At rest only about 0.005% of lit dots change per frame (gate: 0.05% to 1.5%). Shimmer alone, within the allowed limits (amount up to 0.03-0.05, under 0.15 waves per second), is too gentle to reach the gate. Katana's idle life comes from real head, eye and breathing motion, which arrive in steps 2.3 and 2.5. The face is not frozen; it is very calm.
- Compared with R1: the dot grid, brightness and contrast now match closely. The biggest remaining difference is the eyes: the stand-in's eyes are about 45 px wide in a 512 px picture, so the lash line and iris average away. This needs new high-resolution art (step 2.2), not engine changes.

### Decisions
- 2026-12-01: Default `face.toneLevels` is 2, not 3. With 3 levels, midtones became flat fields of grey dots (the "dim grey" bug); with 2 they become a checker of bright dots like R1. The setting still allows 3 or 4.
- 2026-12-01: Report gates count changed dots as a share of lit dots, not of all cells, because empty black cells can never change.
- 2026-12-01: `face.packFolder` is registered but a custom folder is not loaded yet; the built-in pack is used. Loading a user folder comes with the Face Pack builder in step 2.2.
- 2026-12-01: ffmpeg was taken from an existing local install for frame extraction; nothing was added to the project.

### Face Pack tier reached
None yet (stand-in only).

### Known gaps
- Idle stability gate fails until real motion exists (steps 2.3 and 2.5).
- All eight states look identical in step 2.1 by design; only the label changes.
- In small windows the 256 px face is scaled down by the browser, which softens the dots. Per-size dot counts come with Phase 3.
- The mouth-sync test button was removed with the drawn mouth; it returns with real mouth pictures in step 2.4.
## Phase 2 redo — realistic character and real movement (2026-12-02)
- User rejected the anime stand-in. User supplied a realistic black-and-white portrait photo; it is now the Face Pack base (`assets/face/pack/base.png`, 1024x1536). The old stand-in was removed. An attempt to generate art locally was stopped at the user's request; nothing was kept.
- Manifest now holds measured eye, brow and mouth geometry (`rig` block) from the photo.
- Grid raised to 96 x 120 dots at 3 px spacing (288 x 360 px) after the report showed 64 columns gave only 11 x 4 dots per eye. Decision: realism and eye detail come first; `face.dotColumns` can still go back to 64.
- Tone retuned for a real photo (black point 0.16, white point 0.62, gamma 0.8, contrast 1.35).
- Movement uses ONLY the photo's own pixels (`src/shared/face-warp.ts`, mirrored in `reduce.frag.glsl`): blink (lash line slides down, lid filled with the photo's own skin), wide eyes, gaze (iris pixels shift), brows (each side, inner worry), mouth open (lip seam stretches, jaw slides down, inside darkened through a mask), smile and frown (corners move). No shapes are drawn.
- The Rig (`src/shared/face-rig.ts`): critically damped springs, real blink curve with ~15% double blinks, saccades with holds and micro-movements, lid follows gaze, all eight states, happy hold, sound-driven mouth with brow lifts on peaks. Breathing, sway, tilt, lean and nod move the finished dot layer (after the dither).
- Mouth-sync test sound returns in the debug panel (Alt+Shift+D); it now pulses like speech with pauses.
- Report (`npm run face:report`) shows eye strip, mouth strip and all eight states from the real rig. Latest: brightness, highlights, eye size, mouth size, mouth change and sudden-jump checks pass. Not yet passing: blink change 37% (target 60%; this photo's long dark lashes look similar open and closed) and idle stability 0.037% (target 0.05%).
- Tests: 33/33 pass; renderer type check clean.

### Known gaps
- Blink is real-pixel but subtle because of the heavy lashes; a real eyes-closed photo of the same person would make it perfect.
- Head turn is a small sideways shift, not true 3D parallax yet.
- Mouth vowel shapes (O / E) need extra photos; now the mouth only opens and closes, smiles and frowns.
## Fix: face warping during expression changes (2026-12-02)
- Cause: head tilt, lean, breathing and sway rotated/scaled the finished dot layer with a CSS transform. Rotating a fine dot grid makes moving ripple patterns, so the face warped and glitched on every state change.
- Fix: the dot layer never moves now. Head tilt, lean, turn, nod and breathing are applied to the picture before the dots (`headSource` in `face-warp.ts`, `u_head` in the shader). Sway and breathing defaults halved.
- The dot count now follows the face's real on-screen size (`face.minDotColumns` sets the floor), so dots stay crisp in small windows.
- Measured in the running app while clicking through all states: median 0% of dots change per frame; the largest single frame is 3.9% (limit 8%). User confirmed the glitching is gone.
- Dev-only checks: `STUDIO_DEBUG_PORT=9333 npm run dev`, then `node scripts/face-motion-check.mjs 9333` or `node scripts/face-live-check.mjs 9333`. Both read the face from inside the page; neither captures the screen.
- Tests: 34/34 pass.