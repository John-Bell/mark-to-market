# Mark to Market — Architectural Rules

1. **Layer boundaries:** `src/domain/` stays pure TypeScript + Zod. It does not import React, Zustand, Dexie, `src/db/`, `src/store/`, `src/services/`, or browser globals (`window`, `localStorage`, `Math.random`).
2. **UI thinness:** `.tsx` files render view models from `src/store/selectors.ts` and call store actions. No accounting math, margin formulas, P&L calculations, or `packId` branching inside components.
3. **Single-ledger money:** Currency lives in integer minor units (`roundPence`) and shares in signed integers (`> 0` long, `< 0` short). `equity === cash + lmv - smv` and `cashDebit === Math.max(0, smv - cash)` hold after every transition.
4. **NAV vs. AUM:** Trading outcomes (return %, drawdown, Sharpe, win check) derive from unit `navIndex` / `navHistory`, unaffected by LP inflows or redemptions. AUM (`equityPence`) drives leverage, margin checks, redemptions, and the shutdown floor.
5. **Determinism & serializability:** `RunState` stays strictly JSON-serializable (`JSON.parse(JSON.stringify(state))` safe). All randomness flows through `src/domain/rng.ts`.
6. **Plugin isolation:** Engine and UI adapt to `pack.mechanics`, `pack.uiUnlocks`, `pack.rules.currencySymbol`, and `pack.rules.totalWeeks`—no hardcoded `£`, `52`, or `if (packId === ...)` checks.
7. **Offline-first assets:** Fonts, icons, and bundled packs are self-hosted/precached with zero external CDN requests.