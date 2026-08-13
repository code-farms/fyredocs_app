# Accessibility (Phase 21)

What the app guarantees for screen readers, reduced motion, large text, dark
mode, and color-blind users — and the honest ledger of what has actually been
verified on hardware. Guardrails live in `src/__tests__/guardrails.test.ts`;
the rules they enforce are summarized in [DESIGN.md](DESIGN.md)'s
accessibility baseline.

## Semantics the primitives guarantee

- **IconButton** — `label` is a required prop (TypeScript-gated) →
  `accessibilityLabel` + button role + disabled state + ≥44pt hit target.
- **Segmented** — radiogroup wrapper; every option is a `radio` with
  `checked` state. Backs all settings pickers, the viewer reading options,
  and the detail tabs.
- **SettingsRow / SettingsSwitchRow** — one spoken element per row (label +
  caption as the label, trailing value as `accessibilityValue`); a switch row
  IS a switch: row press toggles, the nested RN `Switch` is hidden from the
  tree.
- **Button** — button role + `disabled`/`busy` state + capped label; `min-h`
  sizes grow with large type instead of clipping.
- **Input** — the visual label names the field; the error line is a polite
  live region.
- **Typography** — `Heading` is a `header` (rotor-navigable) capped at 1.4×;
  `Text` capped at 1.8×.
- **Toast** — `alert` role, polite live region, announced on arrival.

## The viewer's screen-reader model

Page bitmaps are Skia canvases — **opaque to screen readers by nature** — so
the extracted text layer is what gets announced:

- Each page cell is one accessible element labeled by `pageA11yLabel`
  (`src/lib/docSearch.ts`): "Page N of M." + the stored page text (`\f`-split,
  drift-clamped, truncated ~400 chars at a word boundary; "No text extracted"
  said honestly). Documents without extracted text should run Extract text
  once — the same prerequisite read-aloud and search already have.
- Page changes are announced ("Page N of M", 500 ms debounce) from a single
  effect that covers swipes, jump-to-page, search and bookmark jumps
  (whose visual feedback is only a border flash), read-aloud auto-advance,
  and thumb-rail taps. Suppressed while read-aloud is speaking.
- Search: the result caption is a polite live region and every prev/next step
  announces where it landed.
- Bookmarks & contents: section captions carry the `header` role for rotor
  navigation; every row is a labeled button ("Go to …, page N").
- **Read aloud doubles as the accessibility feature for long reading**
  (Phase 13): sentence-granular position, page-follow, transport controls all
  labeled. Two honest caveats: expo-speech and VoiceOver/TalkBack share the
  audio channel (they will talk over each other — pause one to use the
  other), and word-level follow is out of scope (`onBoundary` is unreliable
  across engines; sentence granularity is the ceiling).

## Reduced motion

OS reduce-motion (via reanimated's `useReducedMotion` / `ReduceMotion.System`)
is honored everywhere: sheets and skeletons (Phase 8/20), the viewer's
double-tap/pinch zoom and page jumps, the annotate editor's zoom reset, toast
entrances, and grid reorder shuffles. The rule is *snap instead of animate* —
zoom and drag stay fully available. Deliberately kept: Button's sub-100 ms
`active:scale` press feedback (not vestibular-relevant). Deferred: navigator
transition gating (iOS respects the OS setting natively; Android's default
transitions are subtle).

## Dynamic type

Typography caps (1.8 body / 1.4 headings) keep layouts usable at large
scales; `allowFontScaling` is banned. Raw RN `Text` is on a **ratchet**: 18
files remain uncapped (exact list in `guardrails.test.ts`) — migrate
opportunistically, delete the entry, never add one. Text-bearing containers
use `min-h-*` so large type grows the box instead of clipping (Button, Input;
apply to new chips/rows).

## Dark mode & viewer contrast

App chrome is 100% semantic tokens (no `dark:` variants; hex is guardrailed).
The viewer's page pixels are content, not tokens, so they get their own
treatment: `viewerTheme: 'auto'` (the default) resolves night when the app is
dark so a dark UI never frames a full-white page; in night theme the inverted
paper (≈0.06 luminance) is nearly identical to the `#141414` backdrop —
contrast math pinned in `viewer.test.ts` — so a `HUD.viewerPageEdge` hairline
marks the page boundary.

## Color-blind policy

**State is never conveyed by color alone.** Every color signal pairs with
text, an icon, or a shape cue (StatusBadge text, FilterCarousel check badge,
DraggableGrid drop-target scale, flash state in its label). A viewer
daltonization matrix (the night/sepia mechanism) and a full alternate palette
were considered and recorded in TODO.md as deferred — the policy is the
universally-beneficial baseline.

## Device-pass ledger

Same convention as [PERF.md](PERF.md) / [E2E.md](E2E.md): a row is real when
it has run on hardware, and not before.

| Pass | Status | Device / OS / date | Notes |
| --- | --- | --- | --- |
| VoiceOver sweep (all screens) | ⏳ pending | | Focus order, announcement noise (raise the 500 ms debounce to 800 ms if page announcements chatter on fast scrolls) |
| TalkBack sweep (all screens) | ⏳ pending | | Includes live-region behavior — Android coalesces politely differently |
| Large-text pass (largest iOS accessibility size) | ⏳ pending | | Button/Input growth, tab bar truncation, ratchet-list screens are the known risks |
| Dark-mode eyeball pass | ⏳ pending | | Including night-theme page edge + search-highlight legibility over inverted pixels |
| Landscape / split-screen device pass | ⏳ blocked | | Blocked on a dev-client rebuild (`app.json` orientation is build-time; see DESIGN.md landscape table) |
| Reduced-motion device check | ⏳ pending | | OS setting on: viewer zoom snaps, sheets fade, toasts appear statically |

**Honesty note:** everything above the ledger is enforced by code and tests;
nothing in the ledger has been verified on a device yet. The semantics can be
right and the experience still wrong (focus order, verbosity, timing) — only
the device passes retire that risk.
