---
name: "Mark to Market"
description: "Refined modern institutional trading terminal design system for Mark to Market, a dark-mode leveraged short-selling strategy game."
---

## Overview

Mark to Market is a turn-based hedge fund and leveraged short-selling strategy game built as an offline-first iOS PWA. Its visual language blends institutional trading terminals ("Bloomberg meets clean iOS fintech") with crisp dark matte surfaces, 1px hairline borders, and strict typographic hierarchy.

The interface is calm under pressure: zero cluttered spreadsheet tables, zero neon cyber gimmicks, and zero decorative gradients. Every color carries strict semantic meaning—most critically, Electric Violet (`#8B5CF6`) identifies **Short** position direction so players never confuse directional exposure with Crimson Rose (`#F43F5E`) **Loss / Margin Breach**.

## Colors

All surfaces use deep charcoal and slate graphite neutrals rather than pure black to prevent text halation. Status and directional hues are strictly semantic.

- **Canvas & Surfaces:** Deep charcoal (`#0B0D12`) canvas with elevated slate graphite (`#141821`) cards and `#232A38` 1px hairline borders.
- **Directional Accents:** Emerald (`#10B981`) marks LONG positions; Electric Violet (`#8B5CF6`) marks SHORT positions.
- **P&L & Risk States:** Profit (`#22C55E`), Caution / HTB / Mid-Cushion (`#F59E0B`), and Loss / Liquidation Danger (`#F43F5E`).
- **Button Ink Contrast:** Keep dark ink (`#0B0D12`) on `#8B5CF6` Short and `#F43F5E` Danger filled buttons for clear legibility.

```yaml
colors:
  background: "#0B0D12"
  on-background: "#F3F5F9"
  surface: "#141821"
  on-surface: "#F3F5F9"
  surface-elevated: "#1A202C"
  on-surface-elevated: "#F3F5F9"
  surface-muted: "#0F1219"
  on-surface-muted: "#8B95A7"
  on-surface-variant: "#8B95A7"
  outline: "#232A38"
  outline-variant: "#313A4D"
  primary: "#F3F5F9"
  on-primary: "#0B0D12"
  long: "#10B981"
  on-long: "#042419"
  long-container: "#0A281E"
  on-long-container: "#6EE7B7"
  short: "#8B5CF6"
  on-short: "#0B0D12"
  short-container: "#21153B"
  on-short-container: "#DDD6FE"
  profit: "#22C55E"
  on-profit: "#052611"
  profit-container: "#0A2917"
  on-profit-container: "#86EFAC"
  caution: "#F59E0B"
  on-caution: "#1F1200"
  caution-container: "#2D1D06"
  on-caution-container: "#FCD34D"
  danger: "#F43F5E"
  on-danger: "#0B0D12"
  danger-container: "#330D16"
  on-danger-container: "#FDA4AF"
```

## Typography

A clean geometric sans-serif (**Albert Sans**) anchors all UI labels, headers, and numeric readouts with `tabular-nums` enforced on every price, percentage, P&L figure, and week countdown. **Lato** supports dense multi-line rationales and autopsy notes, while **Spline Sans Mono** is used for ticker symbols and compact ledger codes. All fonts are self-hosted via `@fontsource/*` with zero external CDN requests.

```yaml
typography:
  display-lg:
    fontFamily: "Albert Sans"
    fontSize: 36px
    fontWeight: 700
    lineHeight: 42px
    letterSpacing: -0.75px
  display-lg-mobile:
    fontFamily: "Albert Sans"
    fontSize: 28px
    fontWeight: 700
    lineHeight: 34px
    letterSpacing: -0.5px
  headline-lg:
    fontFamily: "Albert Sans"
    fontSize: 24px
    fontWeight: 700
    lineHeight: 30px
    letterSpacing: -0.4px
  headline-md:
    fontFamily: "Albert Sans"
    fontSize: 18px
    fontWeight: 600
    lineHeight: 24px
    letterSpacing: -0.2px
  title-md:
    fontFamily: "Albert Sans"
    fontSize: 15px
    fontWeight: 600
    lineHeight: 20px
    letterSpacing: -0.1px
  body-md:
    fontFamily: "Lato"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 20px
    letterSpacing: 0px
  body-sm:
    fontFamily: "Lato"
    fontSize: 12px
    fontWeight: 400
    lineHeight: 16px
    letterSpacing: 0.1px
  label-md:
    fontFamily: "Albert Sans"
    fontSize: 13px
    fontWeight: 600
    lineHeight: 18px
    letterSpacing: 0px
  label-sm:
    fontFamily: "Albert Sans"
    fontSize: 12px
    fontWeight: 600
    lineHeight: 14px
    letterSpacing: 0.3px
  mono-md:
    fontFamily: "Spline Sans Mono"
    fontSize: 13px
    fontWeight: 600
    lineHeight: 18px
    letterSpacing: 0.2px
  mono-sm:
    fontFamily: "Spline Sans Mono"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 14px
    letterSpacing: 0.2px
```

## Layout & Spacing

Designed for large iOS Pro Max mobile viewports (`~440 × 956` logical CSS pixels) while scaling cleanly down to narrower phones (`390px`) with comfortable one-handed thumb reachability and minimum `44px` touch targets on all interactive controls.

Safe areas are handled dynamically with `viewport-fit=cover` in `index.html` paired with CSS `env(safe-area-inset-top)` on sticky headers and `env(safe-area-inset-bottom)` on the fixed bottom tab bar and modal sheets, alongside `min-h-dvh` root framing.

```yaml
spacing:
  gutter-xs: 4px
  gutter-sm: 8px
  gutter-md: 12px
  gutter-lg: 16px
  gutter-xl: 24px
  section: 20px
  page-margin: 16px
```

## Elevation & Depth

Hierarchy relies on tonal surface stepping (`#0B0D12` canvas → `#141821` card → `#1A202C` elevated row) paired with crisp `1px` hairline borders (`#232A38`). Drop shadows are omitted except on floating modal sheets and end-of-turn alert overlays, which use a dark scrim (`#0B0D12` at 80% opacity) to focus attention.

## Shapes

Cards and action surfaces use tight, disciplined corner radii—modern iOS fintech precision without bubbly softness.

```yaml
rounded:
  sm: 6px
  DEFAULT: 10px
  md: 12px
  lg: 16px
  xl: 24px
  full: 9999px
```

## Motion & Micro-interaction

Transitions are crisp and immediate, reflecting a responsive trading terminal. Interactive taps and segmented toggles settle in `100ms`, while bottom sheets and liquidation overlays enter with a `220ms` decelerating curve and exit in `150ms`. Nothing loops or pulses decoratively.

```yaml
motion:
  state-change:
    duration: 100ms
    delay: 0ms
    timingFunction: ease-out
  surface-enter:
    duration: 220ms
    delay: 0ms
    timingFunction: cubic-bezier(0.2, 0, 0, 1)
  surface-exit:
    duration: 150ms
    delay: 0ms
    timingFunction: cubic-bezier(0.3, 0, 1, 1)
```

## Voice & Content Strategy

Copy is terse, institutional, and unambiguous:

- **Tone:** Direct, analytical, and calm. No arcade slang or exclamation marks.
- **Capitalisation:** Title Case for screen headers, pack titles, and primary action buttons; Sentence case for risk nudges, rationales, and autopsy bullets.
- **Numbers:** Always format currency dynamically using the active scenario pack's `pack.rules.currencySymbol` with `tabular-nums`, explicit `+`/`-` signs on P&L and percentages, and `Week X / {pack.rules.totalWeeks}` turn counters.

## Visual Reference Screens

Canonical static layout mockups and visual references live under `designs/` (for reference only — never bundled into `dist/`):

- **Home — Desks** → `designs/1._home_scenario_packs_desks/`
- **Book — Open Positions** → `designs/2._book_open_positions/`
- **Market — Curated Ticker Tape** → `designs/3._market_curated_ticker_tape/`
- **Desk — Fund Health & Redemptions** → `designs/4._desk_fund_health_redemptions/`
- **What-If Trade Drawer** → `designs/5._what_if_trade_drawer/`
- **Week Resolution & Liquidation Autopsy** → `designs/6._week_resolution_liquidation_autopsy/`
