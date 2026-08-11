# Performance budget — large documents (Phase 17)

A 1000-page PDF is where the viewer either works or embarrasses itself. This
file is the budget, the measurement procedure, and the results ledger. The
budget is measured on the **oldest supported device**, in a **release build**
(dev builds carry the JS inspector and unminified React — their numbers are
noise), against the standard fixture below.

## Budget

| Metric | Budget | How it fails |
|---|---|---|
| Time to first page (cold open of the reader) | < 2.0 s | The probe + first render block on the JS thread |
| Time to first page (warm — doc already opened this session) | < 500 ms | Thumb/placeholder caches missed |
| Dropped frames during a 30 s continuous fling | < 5 % | Render window too wide, eviction churn, decode on the JS thread |
| Peak RSS while reading (after a full-document fling) | < 400 MB | Bitmap window unbounded, evicted page files never released |
| Rendered-page files on disk after a full fling | ≤ render window (12) | `releasePage` not firing on eviction |
| Thumb rail reopen (chrome toggle) | no visible re-render | Thumb cache memory tier missed |

Mechanisms these budgets lean on (all Phase 17): the viewer's LRU deletes
evicted page files (`releasePage`), the two-tier thumb cache
(`src/lib/pdf/thumbCache.ts`), thumb-as-placeholder progressive render, the
`memoryWarning` responder (`src/lib/memoryPressure.ts`), and the page budgets
in `src/lib/budgets.ts`.

## Fixture

```bash
node scripts/make-big-pdf.mjs            # writes big-1000.pdf (1000 pages)
node scripts/make-big-pdf.mjs 250        # custom page count
```

Import the file into the app's library (share sheet or the Files picker), or
`adb push` / drag into the simulator and import from Files.

## Procedure

1. Build release: `npx expo run:ios --configuration Release` /
   `npx expo run:android --variant release`.
2. **Time to first page**: screen-record the tap on the document → first
   visible page; count frames (or use Instruments' "App Launch"/os_signpost
   around the viewer mount if instrumenting). Record cold (first open after
   app launch) and warm (reopen).
3. **Scroll frames**: iOS — Instruments ▸ Core Animation FPS while flinging
   for 30 s. Android — `adb shell dumpsys gfxinfo <package> framestats` reset
   before, dump after; janky/total is the number.
4. **Peak RSS**: iOS — Instruments ▸ Allocations/VM Tracker peak footprint.
   Android — `adb shell dumpsys meminfo <package>` (TOTAL PSS) sampled during
   and after the fling.
5. **Disk boundedness**: after the fling, count rendered page files —
   Android: `adb shell run-as <package> ls cache/ | wc -l`;
   iOS: inspect the app container's Documents root (bare `<uuid>.png` files)
   via Xcode ▸ Devices ▸ Download Container. The count must not exceed the
   render window plus thumbs.
6. **Memory warning**: iOS simulator ▸ Device ▸ Simulate Memory Warning while
   reading; the app must keep the current page, drop the thumb grid briefly,
   and not crash.

## Results

| Date | Device | OS | Build | First page (cold/warm) | Dropped frames | Peak RSS | Notes |
|---|---|---|---|---|---|---|---|
| _to be measured on hardware_ | | | | | | | |

Honesty note: this repo's changes make the budgets *achievable*; the numbers
in this table must come from real hardware — nothing here was measured on a
development host.
