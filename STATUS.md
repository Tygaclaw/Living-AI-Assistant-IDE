# STATUS

## Current phase
Phase 0: Project setup. State: in progress.

## Done
- Read the full project build specification and reviewed both supplied screen recordings.
- Confirmed Node.js, npm and Git are available in the build workspace.
- Created the initial Electron, React, TypeScript and Vite project structure.
- Added the central settings registry and persistence layer.
- Added automated checks for registry coverage, numeric limits and settings persistence.

## How to run it
`npm run dev`

## Decisions
- 2026-12-01: Use Electron, React, TypeScript and Vite as specified in the project plan.
- 2026-12-01: Keep runtime settings in the app's user-data folder so installed app updates do not overwrite them; the project root `settings.json` is the starter configuration.
- 2026-12-01: Build in the available Linux workspace first; move the project to `E:\Studio` on the Windows PC for native Windows testing.
- 2026-12-01: Use Vitest for automated tests and keep Phase 0 free of paid services and API keys.

## Known problems
- The current build environment is Linux, not the target Windows 11 PC. Native Windows launch and packaging have not yet been tested.
- The app window and foundation are being prepared; no chat, character or agent features are included in Phase 0.

## Settings and keys
- Providers configured: none.
- API keys configured: none.

## Next steps
1. Install the listed open-source dependencies, run the tests and production build, then verify the empty desktop window.
