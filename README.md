# Qamooscheh Web

A Duolingo-style web client for the [Qamooscheh](../../Qamooscheh) backend (ASP.NET Core API + CDN-hosted course content). React 19 + TypeScript + Vite, React Router for navigation, TanStack Query for server state, plain CSS Modules for styling.

## Setup

```
npm install
cp .env.example .env.local   # point at your local Qamooscheh.Api + artifacts server
npm run serve:artifacts -- <path-to-Qamooscheh-repo>/artifacts   # in its own terminal, stays running
npm run dev
```

`Qamooscheh.Api` must be running (`dotnet run` from the backend repo, default `http://localhost:5239`), and the backend's `artifacts/` folder needs to be served as static files somewhere the browser can fetch it directly — the API is never on the content read path (`API_SPEC.md` §1), so this client fetches course JSON straight from that origin. `scripts/serve-artifacts.mjs` is a minimal stand-in for `docker/nginx/artifacts.conf` (the backend's production CDN config): same URL shape (no path prefix — a request for `/course/fa/v2/manifest.json` resolves straight to `<artifacts>/course/fa/v2/manifest.json`) and CORS enabled, since it's a different origin from the Vite dev server. `VITE_CONTENT_BASE_URL` should be that server's plain origin (`http://localhost:8080`, no `/artifacts` suffix) — `api/content.ts` appends `/course/{code}/v{version}` itself.

The artifacts directory has to actually contain a published course before any of this works — run the backend's `Qamooscheh.Publisher publish` (not just `build`) against your local Postgres at least once; `build` alone only writes files, `publish` also inserts the `course_version` row `GET /v1/bootstrap` needs. See the backend's own `tools/Qamooscheh.Publisher/README.md`.

## Deploy

Meant to run alongside `Qamooscheh`'s own `docker compose` stack on the same host — same conventions (bound to `127.0.0.1` only, a host nginx is the sole public entry point, `WEB_PORT` continues that repo's `API_PORT`/`ARTIFACTS_PORT` numbering).

```
cp .env.docker.example .env.docker   # fill in the real API/CDN origins — see that file
docker compose --env-file .env.docker up -d --build
```

`.env.docker` is deliberately not named `.env` — docker-compose auto-loads a plain `.env`, and Vite's dev server *also* auto-loads a plain `.env` (in every mode, not just dev), so a docker-only `.env` sitting at the repo root would leak production URLs into local `npm run dev` runs. Always pass `--env-file .env.docker` explicitly.

Unlike the backend, there's no runtime config step here: Vite bakes every `VITE_*` value into the built bundle at Docker *build* time (`Dockerfile`'s build args, sourced from `.env.docker`). Changing the API or CDN origin later means `docker compose --env-file .env.docker up -d --build` again, not just a restart — the right tradeoff for one server with one environment, not something worth an extra runtime-injection mechanism for.

`deploy/host-nginx-app.conf.example` is a reference vhost for whatever host nginx terminates TLS — sits alongside `Qamooscheh`'s own `deploy/host-nginx.conf`, which has the `api.<domain>`/`cdn.<domain>`/`dash.<domain>` equivalents. Same domain placeholder convention (`farsi.example`, matching that repo's `.env.example`) in both.

## Layout

- `src/api/` — one module per backend controller, all going through `httpClient.ts` (bearer-token injection, 401-refresh-and-retry) except `content.ts`, which talks to the CDN artifact origin instead.
- `src/types/api.ts` / `src/types/content.ts` — wire types mirrored field-for-field from the backend's `*Contracts.cs` records and `Qamooscheh.Content`'s artifact records. Keep these in sync by re-reading those files, not by guessing.
- `src/domain/` — enums mirrored from `Qamooscheh.Domain`, plus pure client-side logic that re-derives server rules for display purposes only (`pathProgress.ts`'s skill-unlock gate and arc grouping, `roadLayout.ts`'s branching-road geometry, `exerciseResolution.ts`'s composite-exercise mode picker, `answerFeedback.ts`'s instant-feedback dispatcher) — every one of these is re-checked authoritatively server-side. `domain/language.ts` maps course code to writing direction/font; `domain/persian/` is a faithful TS port of `Qamooscheh.Persian`'s normalization tiers and comparators, for feedback only.
- `src/hooks/` — TanStack Query hooks per feature, plus `useLessonEngine.ts` (the standard lesson state machine), `useSkillWalkthrough.ts` (the simpler story/conversation/song read-through, sharing the same submit path), `useCheckpoint.ts` (the placement-test flow), and `useSkipConfirmation.ts` (the shared "skip this lesson/chapter" confirm-and-remember flow).
- `src/theme/` — `PathThemeProvider`, the swap point for a themeable path: one `PathTheme` (layout numbers, per-category icons, an optional background motif) drives both the branching road and the CSS custom properties path components read. Ships with one neutral default this pass.
- `src/auth/` — token persistence + refresh, `RequireAuth` route guard.
- `src/components/`, `src/pages/` — UI, grouped by feature (`lesson/`, `path/`, `layout/`, `common/`). `path/` is the branching road (`SkillRoad`) plus the arc-grouped list (`SkillList`) for everything that isn't a standard skill; `pages/StoryPage.tsx` is where a story/conversation/song skill is actually taken.

## Status

The general-purpose core is built: auth, bootstrap, the skill path, the lesson engine (word bank / type-in / match / speak), checkpoints, profile, friends, leagues, and settings (`GET`/`PUT /v1/prefs`), all wired to the real API contracts.

The first language-specific pass — Persian — is also done: RTL layout and native font stack for exercise content (`DirectionalText`), a tap-to-type Persian keyboard respecting `keyboard_mode` (contextual vs. isolated/ZWNJ-separated), a vocabulary panel surfacing the lexeme index's gloss/romanization, inline "Arabic vs. Persian codepoint" correction hints as the learner types, and instant correct/accepted-with-correction/incorrect feedback driven by a verified TS port of `Qamooscheh.Persian`'s normalizer and comparators (never authoritative — the server re-grades every submission).

The offline submission queue now flushes itself: `useOfflineQueueFlush` (mounted once in `AppShell`) retries on every browser `online` event and on same-tab queue changes, merges returned card state, and surfaces a small "N pending sync" badge while sessions are queued.

The app is installable (PWA): `public/manifest.webmanifest` names it and its icons (`public/icons/`, drawn by `scripts/generate-icons.mjs` from the Android placeholder mark), and `public/sw.js` caches every file of the build on install so the installed app opens offline. `vite.config.ts` (`precacheBuild`) writes the build's file list into the built worker; in dev the list is empty and only the grader's offline files are served. Page loads still go to the network first, so a deploy shows on the next load. The same worker answers the published grader's files from Cache Storage. It is registered by `src/serviceWorker.ts`.

Courses can be downloaded ahead of time for offline Parsles (ledger: `course-offline-download-choice`). The first time a course is opened on a device, two non-blocking cards ask how much of its content and of its audio to keep (current unit and next 2, current unit only, or Whole Course, each with its size from the manifest's `sizes` and `units[].bytes`/`audioBytes`, worked out in `src/domain/downloadSizes.ts`); Settings → Downloads changes either. The choice is saved per device in the local prefs. `src/lib/offlineDownload.ts` puts the chosen files into Cache Storage in the background: text into the version's `content:{code}/v{version}` cache, recordings into one shared `audio:recordings` cache (content-addressed, so only missing ones are fetched). The window follows the learner's current unit, deleting lessons and recordings that fell out of it, and `public/sw.js` answers course files and recordings from those caches, cutting byte ranges for `<audio>`. A new version downloads silently, except on mobile data (`navigator.connection` says `cellular` or Save-Data), where it asks first with the size. Offline, a unit that isn't downloaded shows only its header.

The streak (`GET /v1/streak` — one number across every enrolled language, counted in the learner's own time zone and day start server-side) shows in the header beside the course switcher (`StreakCounter`) and, with the longest streak, on the Profile page. Plain warm-colored text for now, no icon (`--color-streak-*` in `index.css`; a zero streak is muted grey). Every submit path — a lesson, a story, a checkpoint, an offline-queue flush — invalidates it, so finishing a lesson ticks it over without a refresh.

Google sign-in is wired up (`GoogleSignInButton` on both Login and Register — one button covers both, since `AuthService.GoogleSignInAsync` creates a new account the first time a Google identity is seen). Hidden entirely when `VITE_GOOGLE_CLIENT_ID` is unset.

The path screen is a themed, branching road: standard skills render as a winding SVG path (`SkillRoad`) where alternate skills sharing a position — the backend's `UnitPosition` grouping — fork and reconverge, both readable as `current` simultaneously ("do either to advance"). Story/conversation/song skills sit in a separate flat list (`SkillList`) below the road, nested under a rail when several share an `arc` (a continuing narrative — e.g. a few chapters following the same characters). Those skills are now actually completable: `/story/:unitKey/:skillKey` fetches one skill straight from the CDN and reads it start to finish (no due-tag filtering, no retry queue), submitting through the same endpoint a standard lesson does. Both the lesson and story screens offer a "Skip" affordance behind a confirm modal, with a "don't ask again" preference kept local to the browser (`localAppPrefs.ts`) rather than synced to the account.

The second language-specific pass — Japanese — is in as well, following the same layered-on-top pattern rather than being baked into the core: two on-screen keyboards (`JapaneseKanaKeyboard`, a JIS kana layout, and `JapanesePhoneticKeyboard`, a romaji IME built on `domain/japanese/romajiToKana.ts` with a candidate picker for kana/kanji conversion), a per-device furigana toggle over kanji, and a keyboard input-method choice (kana vs. phonetic) alongside Persian's own layout-vs-phonetic one. Both languages share the hover/focus word tooltip: any native-script word matching a lexeme can reveal its romanization and/or its English gloss, each independently switchable from the in-lesson settings cog (`showRomanizationHints`, `showTranslationHints` — local per device, like furigana).

Around the lesson core: a first-run onboarding flow (pick a language, then a short tutorial) for accounts enrolled in nothing yet; checkpoints/test-outs (`/checkpoint/:unitKey/:skillKey`) for proving a position's material is already known instead of taking every lesson in it; practice mode, so a lesson with nothing currently due can still be redone (local recap only — no FSRS credit, and never a hard lockout); a header course switcher for learners enrolled in more than one language, with the catalog behind it for adding another; and a per-exercise "report a problem" control that posts to the backend's exercise-report endpoint when content looks wrong.

Not yet built: a `special`/misc skill category (content outside the normal progression, e.g. slang or idioms) — the schema's `category` is a fixed enum today, but the path/list rendering built for story/conversation/song is already category-agnostic below the standard/non-standard split, so a new value there would need no new client-side unlock logic, just a schema value, a theme icon, and content.
