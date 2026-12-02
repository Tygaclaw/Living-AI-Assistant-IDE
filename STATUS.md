# STATUS

## Current phase
Phase 1: App shell and calm look. State: in progress; initial Windows checkpoint passed, fixed-coordinate character refinement is ready for user retest.

## Done
- Read the complete build specification (all 603 lines).
- Reviewed both screen recordings frame by frame at regular intervals and checked key frames with text recognition.
- Confirmed Node.js v22.16.0, npm v10.9.2 and Git v2.47.3 in the available build workspace.
- Created the Electron, React, TypeScript and Vite project structure.
- Added the central settings registry with 80 declared settings across the harness, models, memory, voice, face, calm, safety, tasks and accounts.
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
1. User retests the Phase 1 shell after the character sizing fix at several window sizes and with multiple chat messages.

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
