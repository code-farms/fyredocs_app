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

## Notes / mobile deltas vs. web

- **Live job progress** uses 2s polling (RN has no `EventSource`/SSE).
- **Uploads** use the same presigned multipart flow; the picked file URI is read
  into a Blob and PUT per part via `XMLHttpRequest` (for progress + ETag).
- **Downloads** hit `/api/.../download` (302 → presigned) via
  `FileSystem.downloadAsync` and hand off to the OS share sheet.
- Bespoke on-canvas tools (Sign PDF, Edit PDF) are stubbed with a "use web"
  notice.
