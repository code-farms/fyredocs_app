# FyreDocs Mobile — Design System Rules

Mobile mirror of the web app's `fyredocs_frontend/DESIGN.md`. These are the
rules every screen composes from; new code follows them, old code migrates
opportunistically. Enforcement lives in tests and the guardrail greps at the
bottom.

## Tokens

- Source of truth: `src/global.css` (bare HSL triplets, light + dark).
- **THREE-WAY SYNC**: every token exists in `global.css` + `tailwind.config.js`
  + `src/theme/colors.ts`. The css ↔ colors.ts half is enforced by
  `src/theme/__tests__/tokenSync.test.ts` — run `npm test` after touching
  either file. Keep the Tailwind mapping in step by hand.
- In `className`, use semantic classes (`bg-card`, `text-foreground`,
  `bg-success-subtle`, …) — **never raw Tailwind palette classes or literal
  hex**. For props that need a color VALUE (icon `color=`, SVG,
  ActivityIndicator, gradients, sliders), use `useColors()` / `withAlpha()`.

### The HUD exception

UI composited **over live camera frames or photo pixels** (scanner HUD, quad
overlays, corner handles, page tray on the capture screen) is
theme-independent by design — it must stay legible over arbitrary imagery,
not over the app background. Use the static `HUD` palette from
`src/theme/colors.ts` there; never inline literals. The brand ramp
(`brand50–950`, `onBrand`) is also scheme-static.

Allowlisted literals outside the token system:
- `src/config/tools.ts` watermark ink — document content, not UI.
- `src/lib/library/tagColors.ts` — tag colors are persisted content (stored
  on the tag row); they must not flip with the scheme.
- `src/lib/annotate/inkColors.ts` — annotation ink is baked into exported
  page pixels; it must be identical in both schemes.
- `src/components/AnimatedSplash.tsx` — scheme-independent brand splash.
- `shadowColor: '#000'` — shadows are black by convention.

## Typography

Use `Heading` / `Text` from `@/components/ui/Typography` — don't hand-roll
`text-2xl font-extrabold`. A file migrates wholesale: never import both this
`Text` and react-native's in one file.

| Component | Variant | Classes |
|---|---|---|
| Heading | display | text-3xl font-extrabold tracking-tight |
| Heading | h1 | text-2xl font-extrabold |
| Heading | h2 | text-lg font-bold |
| Heading | h3 | text-base font-semibold |
| Heading | h4 | text-sm font-semibold |
| Text | body-lg / body / body-sm | 16 / 14 / 13px |
| Text | caption | text-xs (12px) |
| Text | overline | text-xs uppercase tracking-wider |

**Floor: 12px.** `text-[10px]` / `text-[11px]` are banned everywhere,
including the camera HUD. Font scaling stays on (`maxFontSizeMultiplier`
1.4 headings / 1.8 body).

## Feedback components

- **Toast** (`toast.success/error/info` from `@/lib/toast`) — async outcomes
  only: a mutation succeeded, a background job failed. Inline validation
  renders inline. Never `Alert.alert` for outcomes.
- **ConfirmSheet** (`confirm({...}): Promise<boolean>` from
  `@/components/ui/ConfirmSheet`) — every destructive confirmation. Never
  nested `Alert.alert`.
- **ActionSheet** (`@/components/ui/ActionSheet`) — contextual menus (was
  `Alert.alert`-as-menu). Actions fire after the sheet dismisses so they can
  chain into a confirm.
- **StatusBadge** (`@/components/ui/Badge`) — every upload/job/export status
  pill. Add new statuses to `STATUS_BADGE`, don't hand-roll pills.
- **Skeleton / ListSkeleton** — lists render skeletons while loading; blank
  screens are not a loading state.
- **ErrorState** — failed queries render this with a retry, never a silent
  empty list. New API list functions must THROW on failure, not return `[]`.
- **EmptyState** — genuinely empty collections.
- **PageHeader** — screen title rows.
- **IconButton** — every icon-only pressable; the required `label` prop is
  the accessibility label.

## Feature flags vs capability detection

Two mechanisms exist; never add a third.

- **Capability flags** (`skiaAvailable`, `printAvailable`, `clipboardAvailable`,
  `mailAvailable`, `secureRandomAvailable`, `pdfRasterAvailable`) answer
  "does this RUNTIME have the native module" — defensive `require` at module
  scope, false until the dev client is rebuilt with the dependency.
  `aiAvailable()` (`src/lib/ai/provider.ts`) is the one non-native member:
  "a real AI provider is registered" (the ai-service proxy, registered in
  the root layout). It pairs with the `aiReading` flag like the rest.
- **Feature flags** (`src/lib/flags.ts`) answer "should this user see this
  YET" — precedence: code defaults (all `true`) < remote (`GET
  /api/config/flags`, gateway env, cached, fail-open) < device-local dev
  overrides (Settings → tap Version ×5 → Developer flags, unlock-gated).

A gated feature checks BOTH: `capabilityAvailable && isFlagEnabled(name)`.
Flags turn shipped features OFF in an emergency (no app-store release) —
a `false` default would dark-launch, so defaults are always `true`.

Entitlement honesty: `isEntitled()` reads the `premiumFeatures` flag. There
is NO billing integration and no plan gate — never render a paywall around
it, and say so in any UI copy that references premium.

## Breakpoints (Phase 18)

Window-size classes, one source of truth in `src/hooks/useBreakpoint.ts` and
pinned against this table by `src/hooks/__tests__/breakpoint.test.ts` — edit
both together or the test names the drift.

| Class    | Window width (dp) | Layout intent                                  |
| -------- | ----------------- | ---------------------------------------------- |
| compact  | < 600             | Phone layouts, bottom sheets, stacked panes    |
| medium   | 600–839           | Wider grids; still single-pane                 |
| expanded | ≥ 840             | Two-pane library, persistent viewer rail, centred dialogs |

Rules:

- Breakpoints are **SIZE-driven, never device-driven** — no `Platform.isPad`,
  no `Device.isTablet`, ever (the test scans src/ for them). An iPad Slide
  Over window is phone-width and must get the compact layout; a Split View
  resize must re-derive live, which `useWindowDimensions` gives for free.
- Grid column counts come from `gridColumns(breakpoint, kind)` — don't
  hardcode `numColumns`/`cols` per screen.
- Height matters too where vertical space is scarce: the viewer hides its
  bottom thumb rail when `height < 500` (phone landscape).

### Landscape audit (Phase 18 — code inspection; device pass pending)

| Screen | Landscape | Notes |
| --- | --- | --- |
| Viewer (scroll + paged) | ✅ | Page math is window-driven; paged mode fits whole page. Bottom rail hidden < 500dp height; expanded gets the persistent left rail |
| Scanner / crop | ✅ by design | Self-locks portrait (`src/lib/orientation.ts`) — the live-quad overlay assumes the portrait 4:3 grid |
| Annotate overview + page editor | ✅ | Letterboxes via container measurements |
| Library / detail / settings / tools | ✅ | ScrollViews, no fixed heights found |
| Sheets (BottomSheet/ActionSheet/Confirm) | ✅ | Expanded widths get centred dialogs; compact landscape keeps the sheet with `maxHeightFraction` |
| _Device pass_ | ⏳ | Fill in on hardware alongside PERF.md's ledger |

## Accessibility baseline

See [ACCESSIBILITY.md](ACCESSIBILITY.md) for the full model and the device-pass ledger.

- Icon-only controls: use `IconButton`, or set `accessibilityRole="button"` +
  `accessibilityLabel` by hand.
- Single-choice pickers: use `Segmented` (radiogroup/radio + checked state by
  construction); hand-rolled chips set `accessibilityRole="radio"` +
  `accessibilityState={{ checked }}` themselves (cloud folder chips,
  FilterCarousel are the precedents).
- Text: 12px floor, font scaling never disabled. Raw RN `Text` must set
  `maxFontSizeMultiplier` (1.8 body / 1.4 headings via Typography) — enforced
  by the ratchet in `guardrails.test.ts`. Prefer `min-h-*` over `h-*` on
  text-bearing containers so large type grows instead of clipping.
- Motion: honor `useReducedMotion()` (or tag layout animations
  `ReduceMotion.System`) in EVERY animation — enforced by `guardrails.test.ts`.
  State changes snap instead of animating; the feature itself (zoom, drag)
  stays available. Exempt: drag-follows-finger shared values (enhance sliders).
- **State is never conveyed by color alone** (the color-blind policy): pair
  every color signal with text, an icon, or a shape cue — StatusBadge's text
  label, FilterCarousel's check badge, DraggableGrid's drop-target scale cue,
  FlashControl's state-carrying label are the precedents.

## Guardrail greps (enforced by jest — `src/__tests__/guardrails.test.ts`)

Since Phase 20 these run on every `npm test` as source-scan assertions
(comment-stripped, so prose mentions of hex can't offend; `*.gen.ts` is
skipped). The test's allowlist and this section must change together:

- **Hex literals** — allowed only in `theme/colors.ts` (token source),
  `config/tools.ts` (watermark default = document content),
  `AnimatedSplash.tsx` (scheme-independent brand), `library/tagColors.ts`
  (persisted content), `annotate/inkColors.ts` (baked into exported pixels),
  `annotate/pdfAnnotsRead.ts` + `annotate/xfdf.ts` (PDF-format wire
  fallbacks, not UI), and `shadowColor: '#000'` lines (platform convention).
- **Tiny fonts** — `text-[10px]`/`text-[11px]` banned everywhere
  (Typography.tsx documents the 12px floor).
- **Font scaling** — the `allowFontScaling` prop is banned outright; the
  baseline is `maxFontSizeMultiplier` caps in Typography.
- **Raw-Text ratchet (Phase 21)** — a file importing `Text` from
  `react-native` must set `maxFontSizeMultiplier`, or hold a slot in the
  test's exact-equality `KNOWN_OFFENDERS` list. Migrations delete their
  entry; new uncapped files can't appear.
- **Reduced motion (Phase 21)** — any file using reanimated animations
  (`withTiming`/`withSpring`/`withRepeat`/`FadeIn*`/`LinearTransition`) must
  reference `useReducedMotion` or `ReduceMotion`. Allowlisted with rationale:
  the enhance editors' drag-follows-finger shared values.
- Icon-only-labeled has no grep: `IconButton`'s required `label` prop
  enforces it structurally, and the component render tests assert it.

The manual one-liners, for spot checks outside jest:

```sh
grep -rEn '#[0-9a-fA-F]{3,8}\b' src --include='*.tsx' --include='*.ts' \
  | grep -vE 'theme/colors\.ts|__tests__|config/tools\.ts|AnimatedSplash\.tsx|shadowColor|library/tagColors\.ts|annotate/inkColors\.ts|annotate/pdfAnnotsRead\.ts|annotate/xfdf\.ts|\.gen\.ts'

grep -rn 'text-\[1[01]px\]' src --include='*.tsx' | grep -v Typography.tsx
```
