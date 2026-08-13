# E2E — Maestro flows (Phase 20)

Maestro only — **Detox is explicitly out of scope** (TODO.md: two e2e
frameworks is worse than one). Flows live in [`.maestro/flows/`](.maestro/flows/),
shared steps in [`.maestro/helpers/`](.maestro/helpers/).

## Prerequisites

1. **A dev client build** — Expo Go cannot load this app's native modules:
   `npx expo run:ios` / `npx expo run:android`, or an EAS build with the
   `development` profile (`development-simulator` for the iOS simulator) from
   [`eas.json`](eas.json).
2. **Metro + backend** — [`scripts/dev-mobile.sh`](scripts/dev-mobile.sh)
   starts Metro with the LAN API base URL and prints the matching backend
   `PUBLIC_ORIGIN` line (flow 04 talks to real job services).
3. **Maestro** — `curl -fsSL "https://get.maestro.mobile.dev" | bash`
4. **Device state** — biometrics DISABLED (Maestro can't drive the OS
   prompt); if a flow needs the app lock, configure PIN `1234`. Flow 02/03
   need at least one multi-page PDF in the library.

## Running

```sh
# iOS
MAESTRO_APP_ID=com.anonymous.fyredocs-app npm run e2e
# Android
MAESTRO_APP_ID=com.anonymous.fyredocs_app npm run e2e
```

## Flows

| Flow | What it proves | Constraints |
| --- | --- | --- |
| `01-scan-save` | Capture (Pro mode) → Create PDF → save → row in library | **Physical device only** (camera). Auto mode's native scanner VC is likely not Maestro-drivable — Pro mode is the tested path |
| `02-read-bookmark-resume` | Open → renderer shows page pill → bookmark → relaunch keeps it | Needs the pdf renderer module in the dev client |
| `03-annotate-save` | Open page editor → draw a pen stroke → Save → Flatten | Needs Skia in the dev client; the swipe drives a real canvas gesture |
| `04-run-tool` | Tools tab → compress → pick file → job runs → Save to device | Needs sign-in + backend; the system file picker is OS UI — reliable on Android, iOS needs the file in Recents |
| `05-app-lock` | Cold start lands on the lock gate; PIN 1234 unlocks to tabs | PIN path only — biometrics are not automatable |

## Results ledger

Same convention as [PERF.md](PERF.md): a flow is real when it has run green
on hardware, and not before.

| Flow | Written | Last run green (device, OS, date) | Notes |
| --- | --- | --- | --- |
| 01-scan-save | ✅ 2026-08-14 | _not yet run_ | |
| 02-read-bookmark-resume | ✅ 2026-08-14 | _not yet run_ | |
| 03-annotate-save | ✅ 2026-08-14 | _not yet run_ | |
| 04-run-tool | ✅ 2026-08-14 | _not yet run_ | |
| 05-app-lock | ✅ 2026-08-14 | _not yet run_ | |

**Honesty note:** all five flows are written against the current selectors
(accessibility labels first — the same labels screen readers use — plus the
`library-item` / `tool-<id>` testIDs added for unlabeled rows), but none has
been executed on a device yet. Until a flow's ledger row carries a green run,
treat its YAML as a spec, not a guarantee — selector drift and OS-UI steps
(file picker, camera) only surface on hardware.
