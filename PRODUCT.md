# Mark to Market — Product & Game Design Brief

## 1. Intent
**Mark to Market** is an offline-first, mobile-first turn-based hedge fund and leveraged short-selling survival game built as an iOS PWA.

It focuses squarely on **active risk, short selling, cost of carry, leverage, and margin survival** rather than passive buy-and-hold investing.

**Core thesis:** *You can be right about an overvalued stock and still get wiped out by a short squeeze before it falls. Being right too slowly still blows you up.*

## 2. Target Player & Session Feel
- **Device & posture:** One-handed portrait play on modern iOS phones (~390px–440px logical width, Pro Max proportions), installed to the Home Screen and fully playable offline (airplane mode).
- **Session length:** Weekly turns keep squeezes and carry costs tense. 10–13 week onboarding "Desks" run ~5–10 minutes; a full 52-week career (four 13-week quarters) runs ~15–25 minutes.
- **Tone:** Calm, dry, institutional trading terminal—no arcade flashing, exclamation marks, or spreadsheet bloat.
- **Persistence & replayability:** Runs are deterministic from their seed and saved write-first to local IndexedDB, supporting multiple concurrent active runs, pause/resume, abandon, and full completed-run history with zero network dependency.

## 3. Core Loop & Prime Brokerage Rules
Each week resolves in a strict deterministic sequence:
1. **Tape & Catalysts:** Check the active market regime, upcoming `Ex-Div This Turn` dates, borrow-rate spikes (`HTB %`), and telegraphed `previewReport` dispatches.
2. **Book & Risk Check:** Inspect open longs and shorts, ongoing `Weekly Carry` (margin interest + borrow fees), `Margin Cushion`, and countdown to the next quarterly LP review.
3. **Execution:** Open, add, trim, cover/close, or flip integer-share positions immediately at current turn prices (with configurable flat commission, default 10 bps). Strictly risk-reducing trades toward zero are **always permitted**, even when equity is below initial margin or max leverage.
4. **Market Tick & Settlement:** Deduct weekly carry and settle dividends at start-of-tick prices (longs receive; shorts pay out of pocket), advance prices and borrow rates, and resolve firing catalysts with plain-English `whyItMoved` explanations.
5. **Reckoning:** Run mark-to-market maintenance margin checks, enforce the AUM shutdown floor, and run Quarterly Investor Reviews every 13th week when enabled.

**Key simulation rules:**
- **Market regimes:** Markets cycle through sticky 2–6 week regimes (`Grind Up`, `Choppy Tape`, `Risk-Off`, `Squeeze Mania`, max 4w for `Squeeze Mania`). `Risk-Off` introduces negative drift and downside tail shocks; `Squeeze Mania` elevates borrow pressure and squeeze frequency.
- **Single-ledger carry & dividends:** Short sale proceeds sit in the unified cash ledger. Margin interest (default 8% APR) accrues only on `cashDebit = max(0, SMV - cash)`, while short borrow fees accrue weekly on each short's market value (`SMV × borrowAPR / 52`). Ex-dividend dates are staggered every **4 weeks** on shorter drills (`< 26w`) and every **13 weeks** (quarterly) on longer campaigns (`≥ 26w`).
- **Deterministic partial liquidation:** Breaching maintenance margin (`equity < MM`) triggers immediate partial forced liquidation with adverse penalty slippage (default `4%`) until equity reaches `MM + 5%` buffer (`liquidationTargetBufferPct`). Shorts liquidate before longs (worst unrealized loss → highest borrow APR → largest GMV; longs by largest GMV). Hitting `equity <= 0` causes instant insolvency.

## 4. Screens & Interaction Pillars
- **Four focused views:** `Home — Desks` (pack progression, active/completed runs, custom JSON pack import, settings) plus the active 3-tab desk shell: `Book` (open positions & risk), `Market` (curated ticker tape & regime banner), and `Desk` (NAV vs. hurdle chart, quarterly LP tracker, regime odds, cumulative carry).
- **What-If Trade Drawer:** Before committing a trade, players preview exact post-trade `Margin Cushion`, `Weekly Carry`, `Ex-Div This Turn` cash flow, and **single-stock liquidation price**—paired with one-tap sizing presets (`10%`, `25%`, `50%`, `Max Safe` keeping `≥ 15%` cushion, and `Max`).
- **Pre-turn guardrails:** An optional confirmation sheet (`confirmTurnWithWarnings`) flags low Margin Cushion (`< 10%`), imminent firing catalysts/squeezes, and open short ex-dividend obligations before advancing the week.
- **Week Resolution & Liquidation Autopsy:** Every turn closes with a compact digest of P&L, carry, catalyst debriefs, and—when breached—a 3-bullet **Liquidation Autopsy** showing exact carry drain, triggering move, and forced-cover math.

## 5. Soft Landing Without Exploitability
Scripted price paths fail in leveraged games because players memorise exact turn numbers and max-leverage them. **Rule:** *script the ruleset, UI unlocks, and windowed conditions—never the price path.*

Every run uses the exact same procedural engine driven by a validated JSON `ScenarioPack`, progressively revealing mechanics and HUD complexity (`uiUnlocks`) while placing windowed `guaranteedCatalysts` so players encounter each core lesson without memorising fixed turns:
- **Desk 1 (`desk01-going-short`):** 10w, +2.0% hurdle, 1.0x cap (100% IM / 50% MM), 40% shutdown floor, 6 stocks, shorting ON, borrow/dividends/squeezes/redemptions OFF. UI shows regime banner only; guarantees a hype earnings-miss catalyst inside Weeks 3–6.
- **Desk 2 (`desk02-cost-of-carry`):** 12w, +2.5% hurdle, 1.5x cap (67% IM / 40% MM), 40% shutdown floor, 8 stocks, borrow fees + dividends ON, squeezes/redemptions OFF. Unlocks borrow badges and carry breakdown; guarantees an activist report inside Weeks 4–7.
- **Desk 3 (`desk03-margin-survival`):** 13w, +2.5% hurdle, 2.5x cap (40% IM / 25% MM), 45% shutdown floor, 8 stocks, borrow fees + dividends ON, Risk-Off heavy, squeezes/redemptions OFF. Unlocks `Margin Cushion`; guarantees a supply shock (Weeks 4–7) and hype rebound (Weeks 8–11).
- **Desk 4 (`desk04-full-desk`):** 13w, +2.5% hurdle, 2.5x cap (40% IM / 25% MM), 50% shutdown floor, 10 stocks, all mechanics ON, Week-13 quarterly LP review (20% redemption on miss). Unlocks Redemption Tracker; guarantees an activist short (Weeks 3–5) and a crowded squeeze (Weeks 7–10).
- **Career 52 (`career-52`):** 52w, +2.5% quarterly hurdle (~+10.38% compounded), 2.5x cap (40% IM / 25% MM), 50% shutdown floor, 12 stocks across all 5 archetypes, 14-template catalyst pool (including two-sided binary events), all mechanics & UI ON, four quarterly LP reviews (2% AUM inflow on beat / 25% AUM redemption on miss).

Surviving to the end unlocks the next bundled tier (`cleared`); beating the target hurdle marks it `mastered`. Custom JSON packs can be imported at runtime (rejecting collisions with bundled `packId`s), are unlocked immediately, and store their own `packSnapshot` per saved run so editing or deleting a pack does not break run history.

## 6. Win/Loss Pressure, Scoring & Grading (Anti-Cash Design)
Sitting in 100% cash cannot be a dominant strategy. Two pressures force active risk-taking:
- **Quarterly Hurdle & LP Redemptions:** Missing the quarterly NAV hurdle pulls cash directly out of the fund (`redemptionPctOnMiss`), shrinking AUM—and immediately re-running the maintenance margin check, which can push a heavily levered book straight into forced liquidation.
- **Shutdown Floor & Insolvency:** Dropping below `shutdownFloorPct` of starting capital shuts the fund down; hitting `equity <= 0` causes instant insolvency.

**Fairness in scoring & grades:**
- **NAV vs. AUM separation:** Time-weighted Unit NAV (`navIndex`) measures actual trading skill (return %, Max Drawdown %, Sharpe-like score, final win check vs. compounded `quarterlyHurdlePct` over `totalWeeks / 13` quarters). Investor inflows and redemptions move **AUM** only, never disguising a redemption as a trading loss (though slippage from redemption-triggered forced liquidation still hits remaining unitholders' NAV).
- **Run Grades (`S`–`F`):** `F` = insolvency or shutdown; `D` = survived with negative NAV return; `C` = survived with non-negative NAV return below hurdle; `B` = beat target hurdle; `A` = `≥ 1.4×` hurdle (min 2% base) with `≤ 25%` max drawdown; `S` = `≥ 2.0×` hurdle (min 2% base) with `≤ 15%` max drawdown.

## 7. Information Design & Fairness Contract
- **No spoiler labels:** Engine `archetype` values (`overvalued-hype`, `crowded-short`, `cash-cow`, `cyclical`, `defensive`) stay strictly hidden inside `src/domain/`. UI shows neutral `sector` plus observable market data (`Beta`, `Vol`, `HTB %`, `Ex-Div This Turn`, sparkline, `previewReport`).
- **Pre-Week-1 market context:** New runs seed 7 prior synthetic weeks (8 sparkline points ending at exact `initialPricePence`) from a derived local sub-seed (`${seed}::pre-week-1-history`) so Turn 1 charts carry realistic momentum without touching starting prices, NAV, or gameplay RNG.
- **Telegraphed danger (no pure slot-machine wipeouts):** Stocks with `squeezeRisk: 'none'` do not receive squeezes. Squeezes and catalysts with `telegraphWeeks >= 1` surface a `previewReport` clue (and elevated borrow rates on crowded shorts) *before* firing, then debrief with `whyItMoved`.
- **Sector-targeted catalysts:** `CatalystTemplateSchema` supports an optional `targetSectors?: string[]` filter (matched case-insensitively alongside `targetArchetype`) so sector-specific headlines never land on a mismatched company.
- **Neutral signals stay neutral:** Pending catalysts display as amber/slate `Event Pending` (not crimson, which signals losses, breaches, or `Squeeze Risk`). Flat `0.0%` displays in muted slate without `+` or green styling.
- **Direction vs. P&L separation:** Emerald = Long, Electric Violet = Short, Profit Green = Profit, Caution Amber = HTB / mid-cushion / pending event, Crimson Rose = Loss / Breach / Squeeze Risk (canonical hex tokens live in [DESIGN.md](DESIGN.md)). A profitable short pairs a Violet side bar with Green P&L.
- **Honest carry previews:** `Ex-Div This Turn` is labelled and previewed separately from ongoing `Weekly Carry` (interest + borrow fees) inside the Trade Drawer so players do not confuse lump-sum dividends with weekly drag.
- **Hero metric over spreadsheets:** Distill brokerage risk into **Margin Cushion** (`(Equity - MM) / GMV` — "max adverse move across your book before forced liquidation").
- **Learn through friction, not walls of text:** One-time dismissible Risk Officer nudges (`first-short`, `first-htb`, `low-cushion`) plus the 3-bullet Liquidation Autopsy.

## 8. Deliberate Non-Goals (Push Back Before Adding)
Do **not** add these casually—they undermine the core game loop or mobile simplicity:
- Hardcoded turn-by-turn price decks inside bundled packs.
- Stop-loss orders with guaranteed exact fills (removes gap/squeeze risk).
- 1-turn margin-call grace periods before liquidation (removes the fear of leverage).
- Options/puts, limit orders, fractional shares, FIFO/LIFO tax lots, or intraday ticks.
- Desktop multi-column spreadsheet tables or horizontal scrolling data grids.
- Accounts, cloud sync, external CDNs, ads, or scripted buy-and-hold / beginner P/E lesson sprawl.

## 9. Balance Baseline & Known Open Threads
Baseline 500-season Monte Carlo on `career-52.json` (post-NAV separation & dividend/regime normalisation):
- `idle-cash` (100 runs): 0% wins, 100.0% shutdown (£42,188 median final AUM, +0.00% median NAV return, 0.00 avg liq weeks/run, 1.97 avg squeezes/52w) — cannot win passively.
- `balanced-ls` (200 runs): 49.5% wins (99/200), 39.5% shutdown (£65,269 median final AUM, +8.99% median NAV return, 0.06 avg liq weeks/run, 2.30 avg squeezes/52w).
- `naive-htb-short` (200 runs): 3.5% wins (7/200), 96.0% blowup/shutdown (£39,658 median final AUM, -57.69% median NAV return, 1.79 avg liq weeks/run, 1.92 avg squeezes/52w).

**Open threads for future discussion and tuning:**
- Monitor whether `redemptionPctOnMiss: 25` vs. `2%` inflow on beat feels thrilling or overly harsh on narrow quarterly misses (tuning lever lives in pack JSON, not engine code).
- Candidate bonus JSON packs: *Dot-Com Bust*, *Meme Squeeze*, *High-Rate Dividend Trap*, or seeded daily/weekly challenges.
