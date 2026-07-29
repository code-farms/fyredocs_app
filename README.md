# FyreDocs Mobile

React Native (Expo, New Architecture) app for the FyreDocs PDF-tools platform.
It talks to the same Go microservices backend as the web frontend, through the
Caddy edge, and aims for feature parity: the full tool pipeline, a document
workspace, team workspaces (orgs), notifications, and admin analytics.

## Stack

- **Expo SDK 57** + expo-router (file-based routing under `src/app`)
- **NativeWind v4** (Tailwind for RN) for styling
- **@tanstack/react-query** for server state
- Native modules: `expo-document-picker`, `expo-image-picker` (camera + library),
  `expo-file-system` (downloads), `expo-sharing`, `expo-local-authentication`
  (app lock), `expo-secure-store`, `@react-native-async-storage/async-storage`

## Auth model — cookie jar (no backend changes)

Login sets httpOnly `access_token` / `refresh_token` cookies. React Native's
native networking (NSURLSession / OkHttp) persists and resends them
automatically, so there is no `Authorization` header — exactly like the web app.
The API client refreshes once on a 401 and retries. A biometric **app lock**
(opt-in, Profile → App lock) gates app entry in front of the persisted session.

## Configure the backend URL

Copy `.env.example` to `.env` and set `EXPO_PUBLIC_API_BASE_URL`:

- iOS simulator: `http://localhost`
- Android emulator: `http://10.0.2.2` (the default when unset)
- Physical device: your machine's LAN IP, e.g. `http://192.168.1.20`

> **Dev cookies over http:** the backend sets cookies with
> `AUTH_COOKIE_SECURE=true` by default, which browsers/OS drop over plain
> `http://`. For local device testing run the backend with
> `AUTH_COOKIE_SECURE=false`, or tunnel over https.

## Run

This app uses native modules, so it needs a **dev client** build (not Expo Go):

```bash
npm install
npx expo run:ios      # or: npx expo run:android
```

Subsequent runs: `npm start` (Metro) once the dev client is installed.

## Project layout

```
src/app/            expo-router routes: (auth), (tabs), tool/[toolId], orgs, admin, exports
src/api/            HTTP client, auth client, upload client, domain API modules
src/auth/           auth context (cookie session + proactive refresh) + biometric app lock
src/config/         tool registry + nav groups (ported from web) + env
src/hooks/          upload / job pipeline + react-query data hooks
src/lib/            toolApi, jobMapper, download, file picker, formatting
src/components/      UI kit + tool cards + options panels
```

The tool registry (`src/config/tools.ts`) is the single source of truth: all ~40
tools render through the one generic `tool/[toolId]` screen (pick → configure →
upload → process → download), so adding a tool is a registry entry.

## Document scanner

The scan-to-pdf tool opens a full camera scanner (`src/app/scanner/`) instead
of the file picker. Two capture modes:

- **Auto** — the platform's native scanner (VisionKit on iOS / ML Kit on
  Android via `react-native-document-scanner-plugin`): live edge preview,
  auto-capture, perspective correction, multi-page.
- **Pro** — custom `react-native-vision-camera` (v5) screen with **on-device
  live edge detection**: a TypeScript port of the backend's Hough detector
  (`src/lib/scanner/detectLive.ts`, parity-tested against the Go fixtures)
  runs in a frame-processor worklet on the camera's YUV stream at ~6 Hz and
  drives a confidence-colored quad overlay — instant and fully offline. Plus:
  flash modes (off/auto/on/torch), rule-of-thirds grid, A4/Letter/ID framing
  guides, tap-to-capture, long-press burst (×3), continuous batch scanning
  with a page tray. Auto-capture fires when the detected quad holds still
  (`quadStability.ts` drift window), with accelerometer steadiness as a
  secondary gate. In Expo Go (no native modules) Pro mode falls back to the
  original `expo-camera` screen with steadiness-only auto-capture.

Each capture is seeded with the last live-detected quad (offline crop
suggestions), eagerly uploads full-res via the presigned flow, then calls
`POST /api/organize-pdf/detect-edges {uploadId}` as an online refinement that
only overwrites the seed at higher confidence (non-consuming — the same
uploadId feeds the job). Sideways A4/Letter pages get an automatic 90°
rotation suggestion (`autoRotate.ts`; user-overridable in crop).

**On-device filters** (dev builds): every page defaults to one-tap Auto
enhancement; the enhance editor (`src/app/scanner/enhance.tsx`, wand on a
review row or "Apply & enhance" from crop) offers the 11 classic scanner
filters (Original/Color/Magic Color/B&W/Grayscale/Lighten/Darken/High
Contrast/Text/Magazine/Photo), brightness/contrast/sharpness/saturation/
warmth sliders, and noise-reduction / shadow-removal / background-clean /
border-trim toggles. All of it is one SkSL grade shader
(`src/lib/scanner/filters.ts`) rendered live via `@shopify/react-native-skia`
with Reanimated shared-value uniforms (slider drags never re-render React).
On Apply, the filtered page is baked to a ≤4096px JPEG
(`src/lib/scanner/enhanceEngine.ts`) and uploaded in the background; the job
then uses the baked upload with `enhance: 'none'`. Neutral (Original) pages
ship their original upload unchanged. In Expo Go the legacy backend enhance
modes (grayscale / B&W scan / color boost) remain available in review.

The review screen supports reorder/retake/delete, per-page crop adjustment
(draggable corner editor with magnifier loupe + 90° rotation), document-size
detection (A4/Letter/ID from quad aspect), per-page filters (above), and OCR
in eng/deu/fra/spa/hin. The backend (`organize-pdf`) performs the perspective
warp, rotation, and page sizing in pure Go at job time.

EXIF contract: corners are normalized against the *decoded* pixel grid, so
every capture is re-encoded (orientation baked in) before upload. Filter
bakes preserve that grid (modulo uniform scale), so corners stay valid
against the baked upload.

## Local-first library (Phase 3)

The device is the primary document store. An expo-sqlite database
(`src/lib/library/` — pure SQL builders in `queryBuilder.ts`, the only native
imports isolated in `db.ts`/`files.ts`) plus bytes under
`Paths.document/library/docs` hold every saved document and ALL organization
state: nested folders, tags, favorites, pin, archive, trash (30-day local
retention), sort and filters.

Why local is the source of truth: the backend has no fields for any of that,
its list is hardcoded `created_at DESC`, its search is word-based (not
substring), and its metadata PATCH is a **full replace** — writing flags into
`metadata` would destroy `metadata.jobId` and permanently break the
document's download URL. The DB stores file paths RELATIVE to the library
dir (the container path changes per install), and all library react-query
hooks use `networkMode: 'always'` so the store works offline.

Flow: every "Save" after a scan downloads the finished PDF's bytes to the
device first (guests included — the library needs no account), then, for
signed-in users, background-links the server copy that materializes from the
job event (`serverId` on the local row; name-only server PATCH, never
metadata). Cloud documents can be pulled down via "Download to device"
(upserts on serverId — no duplicates). Files tab = **On device / Cloud /
Trash**; the sign-in gate exists only inside Cloud. Local document detail is
`src/app/library/[id].tsx` (share is direct — bytes are local); cloud detail
stays `src/app/document/[id].tsx`.

## Notes / mobile deltas vs. web

- **Live job progress** uses 2s polling (RN has no `EventSource`/SSE).
- **Uploads** use the same presigned multipart flow; the picked file URI is read
  into a Blob and PUT per part via `XMLHttpRequest` (for progress + ETag).
- **Downloads** hit `/api/.../download` (302 → presigned) via
  `FileSystem.downloadAsync` and hand off to the OS share sheet.
- Bespoke on-canvas tools (Sign PDF, Edit PDF) are stubbed with a "use web"
  notice.
