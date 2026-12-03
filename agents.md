# Agent Learnings — Pause10 (`instead`)

Key operational learnings and invariants discovered while working on this repository.

## 1. Splash Screen & Asset Pipeline (`app.json`, `scripts/generate_assets.py`, `assets/`)

- **Square icon + `imageWidth` for `expo-splash-screen`:** Modern `expo-splash-screen` expects a square transparent icon (`1024×1024` RGBA PNG in `assets/splash.png`) paired with an explicit `imageWidth` in `app.json` (currently `220`). Without `imageWidth`, the plugin defaults to `100` dp/pt—and a tall portrait splash image with small centered artwork shrinks down to a tiny emblem.
- **Android 12+ safe zone & transparent background:** Keep the splash emblem within the inner ~62–66% circular safe zone (`ring_outer = 320` on a `1024×1024` canvas, 62.5% diameter) on a transparent `(0, 0, 0, 0)` background so Android 12+'s circular splash mask (`192dp` inside `288dp`) never clips it and no background seam appears against `#0B0F17`.
- **Never run `python3 scripts/generate_assets.py` without target arguments:** `assets/icon.png` is a custom high-resolution glowing icon (~992 KB) that would be overwritten by the flat procedural generator. Always pass explicit targets—for example:
  ```bash
  python3 scripts/generate_assets.py splash
  ```
- **Native rebuild required for splash changes:** Changes to `assets/splash.png` or the `expo-splash-screen` plugin config in `app.json` require a native rebuild (`eas build` or `expo prebuild`) to take effect on iOS/Android devices; Expo Go does not fully reflect native splash screen plugin settings.

## 2. Pause Flow & Streak Accounting (`app/index.tsx`, `src/store/useInsteadStore.ts`)

- **Early alternative selection vs. watch-anyway gate:** Alternative cards on the pause screen (`app/index.tsx`) are immediately tappable during the 10-second pause. Only the `"Continue to app anyway → Set a time limit"` section remains gated behind `isUnlocked`.
- **Completing the pause UI state on early selection:** When an alternative is tapped before the countdown ends, `handleSelectAlternative` immediately sets `secondsLeft(0)` and `isUnlocked(true)` so the timer stops cleanly (avoiding delayed completion haptics/callbacks) and the Android hardware back-button interception is released.
- **Streak idempotency & fresh `get()` after `await`:** In `useInsteadStore.chooseAlternative`, `promiseStreak` is incremented once per session (guarded by `countdownCompletedForSessionId === sessionId || !!previousSession`) and `countdownCompletedForSessionId` is set to `sessionId` so subsequent `recordCountdownComplete()` or `chooseAlternative()` calls in the same session do not double-count. Always read `promiseStreak` and `countdownCompletedForSessionId` fresh from `get()` **after** `await cancelTimeboxNudge(sessionId)` to avoid stale reads across async boundaries.

## 3. Verification in Worktrees

- Git worktrees may not have `node_modules` installed. Check for `node_modules` before running `npm test` or `npm run typecheck`, and report clearly if tests/typechecks could not be executed locally.
