# Mark to Market

An offline-first, mobile-first turn-based hedge fund and leveraged short-selling survival game built as an iOS PWA.

> *You can be right about an overvalued stock and still get wiped out by a short squeeze before it falls. Being right too slowly still blows you up.*

## Play & Install (iOS PWA)

Deployed via GitHub Pages at **`https://john-bell.github.io/mark-to-market/`**.

- **Install on iOS:** Open the link in Safari → **Share** → **Add to Home Screen**.
- **Offline-first:** All fonts, icons, bundled scenario packs, and simulation logic are precached via Workbox; runs persist locally in IndexedDB with zero external network requests.

## Core Features

- **Weekly long/short turns:** Manage a leveraged equity book across shifting market regimes (`Grind Up`, `Choppy Tape`, `Risk-Off`, `Squeeze Mania`), telegraphed catalysts, borrow-rate spikes (`HTB %`), and staggered ex-dividend dates.
- **Cost of carry & prime brokerage math:** Integer minor-unit single-ledger accounting where margin interest accrues on `cashDebit = max(0, SMV - cash)`, shorts pay ongoing borrow fees and ex-dividends out of pocket, and strictly risk-reducing trades are always allowed.
- **What-If Trade Drawer:** Live before/after **Margin Cushion**, projected weekly carry, ex-div cash flow, exact single-stock liquidation price, and one-tap sizing presets (`10%`, `25%`, `50%`, `Max Safe` at `≥ 15%` cushion, `Max`).
- **Deterministic partial liquidation & autopsy:** Breaching maintenance margin triggers immediate partial forced liquidation (shorts first, `4%` adverse slippage to restore `MM + 5%` buffer) with a 3-bullet **Liquidation Autopsy**.
- **Anti-cash LP pressure with fair NAV scoring:** Quarterly Investor Reviews pull AUM on hurdle misses (which can trigger forced liquidation on over-levered books), while trading skill and run grades (`S`–`F`) are scored strictly on time-weighted Unit NAV.
- **Custom Scenario Packs:** Import validated JSON scenario packs at runtime with isolated `packSnapshot` run history.

## Bundled Progression

| Tier | Pack | Length | Leverage Cap (IM / MM) | Key Mechanics Unlocked |
| :--- | :--- | :---: | :---: | :--- |
| 1 | **Desk 1: Going Short** (`desk01-going-short`) | 10w | 1.0x (100% / 50%) | Short selling, single cash ledger, telegraphed catalysts |
| 2 | **Desk 2: Cost of Carry** (`desk02-cost-of-carry`) | 12w | 1.5x (67% / 40%) | HTB borrow fees, margin interest, short ex-dividend outflows |
| 3 | **Desk 3: Margin Survival** (`desk03-margin-survival`) | 13w | 2.5x (40% / 25%) | Full leverage, `Margin Cushion`, Risk-Off regimes, forced partial liquidation |
| 4 | **Desk 4: Full Desk Quarter** (`desk04-full-desk`) | 13w | 2.5x (40% / 25%) | Short squeezes, Week-13 quarterly LP review (`20%` redemption on miss) |
| 5 | **Career Mode: 52-Week Flagship** (`career-52`) | 52w | 2.5x (40% / 25%) | 12 stocks, 12 catalysts, 4 quarterly `+2.5%` LP reviews (`25%` redemption / `2%` inflow) |

## Tech Stack

- **UI & Styling:** React 19, TypeScript, Tailwind CSS v4, self-hosted `@fontsource` typography (`Albert Sans`, `Lato`, `Spline Sans Mono`)
- **State & Storage:** Zustand, Dexie (IndexedDB), write-first persistence
- **Simulation & Validation:** Pure deterministic TypeScript engine + seeded PRNG + Zod schemas
- **Build & Testing:** Vite 6, `vite-plugin-pwa` (Workbox), Vitest, React Testing Library, `fake-indexeddb`

## Project Structure

```text
src/
├── domain/          # Pure TS + Zod simulation engine (no React/browser globals)
│   ├── accounting/  # Integer-pence ledger, margin, carry, partial liquidation
│   ├── engine/      # Turn orchestration, NAV/AUM tracking, grades, Monte Carlo tests
│   ├── market/      # Sticky regimes, price/borrow generation, telegraphed catalysts
│   └── schema/      # Zod ScenarioPackSchema & validator
├── packs/           # Bundled JSON ScenarioPacks (Desks 1–4 + Career 52)
├── db/              # Dexie IndexedDB schema & repositories
├── services/        # Pack registry, unlock status & custom pack validation
├── store/           # Thin Zustand store + memoizable view-model selectors
└── ui/              # Portrait-first PWA screens, modals, charts & components
```

## Development

Requires **Node.js 22+**.

```bash
npm install
npm run dev          # Start local dev server
```

### Scripts

```bash
npm test             # Run full Vitest suite (domain, accounting, Monte Carlo, DB, store, UI)
npm run test:watch   # Watch mode for tests
npm run typecheck    # TypeScript strict check (tsc --noEmit)
npm run build        # Typecheck + production PWA bundle to dist/
npm run preview      # Preview production bundle locally
```

To build for a non-root base path (such as GitHub Pages):

```bash
VITE_BASE_PATH=/mark-to-market/ npm run build
```

## Authoring Custom Scenario Packs

Custom packs are standard JSON files validated against `ScenarioPackSchema` (`src/domain/schema/scenarioPack.ts`) and can be imported directly from the **Home — Desks** screen:

- Use `src/packs/career-52.json` or `src/packs/desk04-full-desk.json` as a starting template.
- Choose a unique `packId` (bundled `packId`s cannot be overwritten).
- Tune `mechanics`, `uiUnlocks`, `rules` (including `currencySymbol` and `totalWeeks`), `marketModel`, `companies`, `catalystPool`, and optional windowed `guaranteedCatalysts` without touching engine code.

## Documentation

- [PRODUCT.md](PRODUCT.md) — Product & game design brief, mechanics, fairness contract, and Monte Carlo balance baseline
- [ARCHITECTURE.md](ARCHITECTURE.md) — Layer boundaries, single-ledger invariants, and architectural rules
- [DESIGN.md](DESIGN.md) — Visual design system, semantic colors, typography, and mobile layout specs

## License

[MIT](LICENSE)
