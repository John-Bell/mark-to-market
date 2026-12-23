import type { ScenarioPack } from '../domain/schema/scenarioPack';
import type { PortfolioMetricsViewModel } from '../store/selectors';
import {
  formatLeverage,
  formatMoney,
  formatPercent,
  getCushionDisplay,
} from './format';

export type GlossaryCategory =
  | 'basics'
  | 'trading'
  | 'carry'
  | 'margin'
  | 'fund';

export type GlossaryTermId =
  | 'short-selling'
  | 'long-position'
  | 'single-ledger-cash'
  | 'net-equity'
  | 'lmv-smv'
  | 'gross-exposure'
  | 'cash-debit'
  | 'weekly-carry'
  | 'borrow-fees'
  | 'short-dividends'
  | 'margin-cushion'
  | 'initial-margin'
  | 'maintenance-margin'
  | 'liquidation-price'
  | 'forced-partial-liquidation'
  | 'short-squeezes'
  | 'market-regime'
  | 'telegraphed-catalysts'
  | 'beta'
  | 'volatility'
  | 'notional'
  | 'commission'
  | 'sizing-capacity'
  | 'unit-nav'
  | 'quarterly-redemptions'
  | 'max-drawdown';

export interface GlossaryEntry {
  readonly id: GlossaryTermId;
  readonly title: string;
  readonly shortLabel?: string;
  readonly category: GlossaryCategory;
  readonly summary: string;
  readonly inGameTip: string;
}

export interface TermLiveDetail {
  readonly label: string;
  readonly value: string;
}

export interface TermLiveContext {
  readonly heading: string;
  readonly rows: readonly TermLiveDetail[];
  readonly note?: string;
}

export const CATEGORY_LABELS: Readonly<Record<GlossaryCategory, string>> = {
  basics: 'Core Positions',
  trading: 'Tape & Orders',
  carry: 'Carry & Cash Flow',
  margin: 'Leverage & Margin',
  fund: 'Fund & Investors',
};

export const CATEGORY_ORDER: readonly GlossaryCategory[] = [
  'basics',
  'trading',
  'carry',
  'margin',
  'fund',
];

export const GLOSSARY_TERMS: Readonly<Record<GlossaryTermId, GlossaryEntry>> = {
  'short-selling': {
    id: 'short-selling',
    title: 'Short Selling (SHORT)',
    shortLabel: 'SHORT',
    category: 'basics',
    summary:
      'Borrowing shares from your prime broker and selling them now, aiming to buy them back (cover) later at a lower price.',
    inGameTip:
      'You profit when the stock falls, but losses have no ceiling if the stock rallies. Purple marks Short direction; green or red shows P&L.',
  },
  'long-position': {
    id: 'long-position',
    title: 'Going Long (LONG)',
    shortLabel: 'LONG',
    category: 'basics',
    summary:
      'Buying shares outright with the expectation that the stock price will rise or pay cash dividends.',
    inGameTip:
      'Longs receive cash on Ex-Div turns and can help balance out a short-heavy book during Grind Up markets.',
  },
  'single-ledger-cash': {
    id: 'single-ledger-cash',
    title: 'Ledger Cash & Short Proceeds',
    shortLabel: 'Ledger Cash',
    category: 'basics',
    summary:
      'All cash sits in one prime-brokerage account. Selling shares short adds those sale proceeds to Ledger Cash, which can make Cash look higher than your Net Equity.',
    inGameTip:
      'That extra cash is not free profit—it is offset by your Short Market Value (SMV) obligation to buy the shares back.',
  },
  'net-equity': {
    id: 'net-equity',
    title: 'Net Equity (AUM)',
    shortLabel: 'Net Equity',
    category: 'basics',
    summary:
      'Your fund’s true mark-to-market value if every open position were closed right now: Ledger Cash + Long Market Value − Short Market Value.',
    inGameTip:
      'Net Equity (also called Assets Under Management, or AUM) governs how much leverage you can take and whether you breach the shutdown floor.',
  },
  'lmv-smv': {
    id: 'lmv-smv',
    title: 'Long & Short Market Value (LMV / SMV)',
    shortLabel: 'LMV / SMV',
    category: 'basics',
    summary:
      'LMV is the current market value of all your open long shares. SMV is the current cost to buy back all your open short shares.',
    inGameTip:
      'As a shorted stock rises, SMV increases and directly reduces your Net Equity.',
  },
  'market-regime': {
    id: 'market-regime',
    title: 'Market Regime',
    shortLabel: 'Regime',
    category: 'trading',
    summary:
      'The multi-week backdrop driving average market drift, volatility, and short-squeeze pressure: Grind Up (steady rise), Choppy Tape (sideways), Risk-Off (selloff), or Squeeze Mania (violent short rallies & rising borrow).',
    inGameTip:
      'Regimes are sticky for 2+ weeks. Check Desk → Macro & Regime Odds to see how often each regime occurs in this scenario.',
  },
  'telegraphed-catalysts': {
    id: 'telegraphed-catalysts',
    title: 'Events & Catalysts',
    shortLabel: 'Event Pending',
    category: 'trading',
    summary:
      'Research alerts that telegraph an upcoming company event—such as an earnings miss, regulatory update, activist report, or crowded short squeeze—at least one week before it fires.',
    inGameTip:
      'Tap any flagged stock to read the full event brief and adjust your Long or Short position before advancing the week. Events are your clearest edge and biggest danger.',
  },
  beta: {
    id: 'beta',
    title: 'Beta',
    shortLabel: 'Beta',
    category: 'trading',
    summary:
      'How strongly a stock tends to move with the broader market regime. A Beta of 1.0 moves roughly in line with the market; 1.5 amplifies swings by ~50%; 0.5 is defensive.',
    inGameTip:
      'High-beta stocks magnify gains and losses in Grind Up and Risk-Off regimes. Low-beta stocks offer steadier ballast.',
  },
  volatility: {
    id: 'volatility',
    title: 'Weekly Volatility (Vol)',
    shortLabel: 'Vol %',
    category: 'trading',
    summary:
      'The typical weekly percentage swing of a stock’s price during normal trading, before any discrete catalyst shock.',
    inGameTip:
      'High volatility widens weekly P&L swings—keep smaller position sizes or a wider Margin Cushion on high-Vol names.',
  },
  notional: {
    id: 'notional',
    title: 'Notional Value',
    shortLabel: 'Notional',
    category: 'trading',
    summary:
      'The total market value of the trade you are previewing (Shares × Current Price), before accounting for leverage or margin.',
    inGameTip:
      'Compare Notional against your Net Equity to gauge how concentrated a single bet is.',
  },
  commission: {
    id: 'commission',
    title: 'Commission (bps)',
    shortLabel: 'bps',
    category: 'trading',
    summary:
      'Brokerage execution fee quoted in basis points (100 bps = 1.00%, so 10 bps = 0.10% of the trade’s notional value).',
    inGameTip:
      'Commission is deducted immediately from cash when you execute, so rapid churning eats into your hurdle return.',
  },
  'sizing-capacity': {
    id: 'sizing-capacity',
    title: 'Sizing Presets & Max Safe',
    shortLabel: 'Max Safe',
    category: 'trading',
    summary:
      'Quick chips size your order as a percentage of your remaining trading capacity allowed by Initial Margin and the pack’s leverage cap.',
    inGameTip:
      'Max Safe automatically caps the trade so your post-trade Margin Cushion stays at 15% or higher—the healthy green zone.',
  },
  'weekly-carry': {
    id: 'weekly-carry',
    title: 'Weekly Carry',
    shortLabel: 'Weekly Carry',
    category: 'carry',
    summary:
      'The recurring weekly cash cost of holding your current book: Short Borrow Fees plus Margin Interest on any Cash Debit.',
    inGameTip:
      'Carry is deducted every week before prices move. Even if your thesis is right, holding expensive shorts too long bleeds equity.',
  },
  'borrow-fees': {
    id: 'borrow-fees',
    title: 'Borrow Rate (GC vs. HTB)',
    shortLabel: 'HTB %',
    category: 'carry',
    summary:
      'The annualised fee charged to borrow shares you sell short (paid weekly as Short Value × Borrow APR ÷ 52). GC (General Collateral) is cheap; HTB (Hard to Borrow, ≥15% APR) is costly.',
    inGameTip:
      'High HTB rates drain cash every week and warn that short interest is crowded—making the stock a prime squeeze candidate.',
  },
  'short-dividends': {
    id: 'short-dividends',
    title: 'Ex-Dividend (Ex-Div This Turn)',
    shortLabel: 'Ex-Div',
    category: 'carry',
    summary:
      'On an Ex-Div turn, cash dividends settle before prices move. Long holders receive cash; short sellers must pay the dividend out of pocket.',
    inGameTip:
      'Shown separately from ongoing Weekly Carry because it is a one-turn cash flow. Cover high-yield shorts before Ex-Div if the payout hurts your thesis.',
  },
  'cash-debit': {
    id: 'cash-debit',
    title: 'Cash Debit & Margin Interest',
    shortLabel: 'Cash Debit',
    category: 'carry',
    summary:
      'The amount of cash you are effectively borrowing from the prime broker when your Short Market Value exceeds your Ledger Cash (or when Cash is negative).',
    inGameTip:
      'Margin interest accrues weekly on your Cash Debit. Keeping Cash Debit low reduces recurring carry drag.',
  },
  'gross-exposure': {
    id: 'gross-exposure',
    title: 'Gross Exposure & Leverage',
    shortLabel: 'Gross Exposure',
    category: 'margin',
    summary:
      'Total absolute value of your open longs plus shorts (LMV + SMV). Gross Leverage is Gross Exposure divided by Net Equity (e.g. 2.0x means you hold twice your equity in open positions).',
    inGameTip:
      'Higher leverage multiplies both profits and losses—and shrinks the adverse move needed to trigger forced liquidation.',
  },
  'margin-cushion': {
    id: 'margin-cushion',
    title: 'Margin Cushion',
    shortLabel: 'Margin Cushion',
    category: 'margin',
    summary:
      'The uniform adverse move (%) across your entire book that would push Net Equity below Maintenance Margin: (Equity − Maintenance Margin) ÷ Gross Exposure.',
    inGameTip:
      'Above 15% is healthy (green), 5–15% is caution (amber), and below 5% is danger (red). Reducing positions always raises your cushion.',
  },
  'initial-margin': {
    id: 'initial-margin',
    title: 'Initial Margin Requirement',
    shortLabel: 'Initial Margin',
    category: 'margin',
    summary:
      'The minimum Net Equity required to open new positions or add to existing ones, calculated as a percentage of Gross Exposure.',
    inGameTip:
      'Even if your equity falls below Initial Margin, strictly risk-reducing trades toward zero are always allowed.',
  },
  'maintenance-margin': {
    id: 'maintenance-margin',
    title: 'Maintenance Margin Requirement',
    shortLabel: 'Maint. Margin',
    category: 'margin',
    summary:
      'The floor your Net Equity must stay above at the end of every week to keep your positions open.',
    inGameTip:
      'If Net Equity drops below Maintenance Margin after a week settles, the broker immediately runs forced partial liquidation—with no grace period.',
  },
  'liquidation-price': {
    id: 'liquidation-price',
    title: 'Single-Stock Liquidation Price',
    shortLabel: 'Liq. Price',
    category: 'margin',
    summary:
      'The exact price for this one stock (holding all other stocks flat) that would push your book below Maintenance Margin.',
    inGameTip:
      'Always check the percentage move in parentheses before confirming a leveraged short or long. "Unreachable" means this stock alone cannot liquidate you.',
  },
  'forced-partial-liquidation': {
    id: 'forced-partial-liquidation',
    title: 'Forced Partial Liquidation',
    shortLabel: 'Liquidation',
    category: 'margin',
    summary:
      'When Net Equity breaches Maintenance Margin, the prime broker forcibly closes positions (shorts first, worst losers first) with adverse penalty slippage until a safety buffer is restored.',
    inGameTip:
      'Penalty slippage locks in painful losses at the worst possible price. Trim before a breach rather than letting the broker close you out.',
  },
  'short-squeezes': {
    id: 'short-squeezes',
    title: 'Short Squeeze (Squeeze Risk)',
    shortLabel: 'Squeeze Risk',
    category: 'margin',
    summary:
      'A sharp upward price shock on a heavily shorted stock—often sparked by buyout rumours or borrow recalls—forcing short sellers to cover at steep losses.',
    inGameTip:
      'Watch for crimson Squeeze Risk badges and high HTB borrow rates. Never oversize a short with an active squeeze warning.',
  },
  'unit-nav': {
    id: 'unit-nav',
    title: 'Unit NAV & Target Hurdle',
    shortLabel: 'Unit NAV',
    category: 'fund',
    summary:
      'Your pure time-weighted investment performance indexed from 100.0, cleanly separated from investor deposits or withdrawals (LP flows).',
    inGameTip:
      'Surviving the full run clears the desk; beating the compounded hurdle rate on Unit NAV wins and masters it. Sitting in 100% cash will miss the hurdle.',
  },
  'quarterly-redemptions': {
    id: 'quarterly-redemptions',
    title: 'Quarterly LP Review & Redemptions',
    shortLabel: 'LP Review',
    category: 'fund',
    summary:
      'Every 13 weeks, outside investors (Limited Partners, or LPs) compare your trailing quarterly Unit NAV against the hurdle. Beating brings cash inflows; missing triggers cash redemptions.',
    inGameTip:
      'Redemptions pull cash directly out of AUM without changing Unit NAV—but losing cash immediately re-runs the Maintenance Margin check and can trigger liquidation.',
  },
  'max-drawdown': {
    id: 'max-drawdown',
    title: 'Max Drawdown',
    shortLabel: 'Max Drawdown',
    category: 'fund',
    summary:
      'The largest peak-to-trough percentage drop in your fund’s Unit NAV recorded during the run.',
    inGameTip:
      'Top grades (A and S) require both beating the hurdle and keeping Max Drawdown disciplined.',
  },
};

// Sanitize currency examples dynamically so no glossary prose leaks a fixed symbol.
function normalizeExampleCurrency(text: string, currencySymbol: string): string {
  return text.replace(/£/g, currencySymbol);
}

export function getGlossaryEntry(
  id: GlossaryTermId,
  currencySymbol: string = '$',
): GlossaryEntry {
  const raw = GLOSSARY_TERMS[id];
  return {
    ...raw,
    summary: normalizeExampleCurrency(raw.summary, currencySymbol),
    inGameTip: normalizeExampleCurrency(raw.inGameTip, currencySymbol),
  };
}

/**
 * Maps a scenario pack's active mechanics, UI unlocks, and conceptsUnlocked
 * into an ordered, deduplicated list of glossary terms relevant to that desk.
 * Strictly pack-driven — zero packId branching.
 */
export function getActiveDeskConceptIds(pack: ScenarioPack): readonly GlossaryTermId[] {
  const ordered: GlossaryTermId[] = [];
  const add = (id: GlossaryTermId) => {
    if (!ordered.includes(id)) {
      ordered.push(id);
    }
  };

  if (pack.mechanics.allowShorting) {
    add('short-selling');
    add('single-ledger-cash');
  } else {
    add('long-position');
  }

  if (pack.catalystPool.length > 0) {
    add('telegraphed-catalysts');
  }

  if (pack.mechanics.enableBorrowFees) {
    add('borrow-fees');
  }
  if (pack.mechanics.enableDividends) {
    add('short-dividends');
  }
  if (pack.mechanics.enableBorrowFees || pack.mechanics.marginInterestAprPct > 0) {
    add('weekly-carry');
  }
  if (pack.mechanics.maxLeverage > 1) {
    add('gross-exposure');
  }
  if (pack.uiUnlocks.showMarginCushion || pack.mechanics.maxLeverage > 1) {
    add('margin-cushion');
    add('forced-partial-liquidation');
  }
  if (pack.mechanics.enableSqueezes) {
    add('short-squeezes');
  }
  if (pack.mechanics.enableRedemptions) {
    add('quarterly-redemptions');
  }
  if (pack.uiUnlocks.showRegimeBanner) {
    add('market-regime');
  }
  add('unit-nav');

  return ordered;
}

/**
 * Computes optional live numbers and pack rule figures to display inside the
 * tap-to-define sheet so newcomers see the concept connected to their real book.
 */
export function buildTermLiveContext(
  termId: GlossaryTermId,
  pack: ScenarioPack | null,
  metrics: PortfolioMetricsViewModel | null,
): TermLiveContext | null {
  if (!pack) {
    return null;
  }

  const sym = pack.rules.currencySymbol;

  switch (termId) {
    case 'single-ledger-cash':
    case 'net-equity':
    case 'lmv-smv':
      if (!metrics) return null;
      return {
        heading: 'Your Book Right Now',
        rows: [
          { label: 'Ledger Cash', value: formatMoney(metrics.cashPence, sym) },
          { label: '+ Long Value (LMV)', value: formatMoney(metrics.lmvPence, sym) },
          { label: '− Short Value (SMV)', value: formatMoney(metrics.smvPence, sym) },
          { label: '= Net Equity', value: formatMoney(metrics.equityPence, sym) },
        ],
        note:
          metrics.smvPence > 0
            ? 'Short sale proceeds sit inside Ledger Cash, offset by SMV owed.'
            : undefined,
      };

    case 'gross-exposure':
      if (!metrics) return null;
      return {
        heading: 'Current Exposure & Cap',
        rows: [
          { label: 'Gross Exposure (LMV + SMV)', value: formatMoney(metrics.gmvPence, sym, { decimals: 0 }) },
          { label: 'Current Leverage', value: formatLeverage(metrics.grossLeverage) },
          { label: 'Desk Leverage Cap', value: `${pack.mechanics.maxLeverage.toFixed(1)}x` },
        ],
      };

    case 'margin-cushion':
    case 'maintenance-margin':
    case 'initial-margin':
    case 'forced-partial-liquidation':
      if (!metrics) return null;
      return {
        heading: 'Margin Rules & Cushion',
        rows: [
          { label: 'Current Cushion', value: getCushionDisplay(metrics.marginCushionPct).valueLabel },
          {
            label: 'Initial Margin',
            value: `${pack.rules.initialMarginPct}% (${formatMoney(metrics.initialMarginRequiredPence, sym, { decimals: 0 })})`,
          },
          {
            label: 'Maintenance Margin',
            value: `${pack.rules.maintenanceMarginPct}% (${formatMoney(metrics.maintenanceMarginRequiredPence, sym, { decimals: 0 })})`,
          },
          {
            label: 'Liquidation Slippage',
            value: `${pack.mechanics.liquidationSlippagePct}% penalty`,
          },
        ],
      };

    case 'weekly-carry':
    case 'cash-debit':
    case 'borrow-fees':
      if (!metrics) return null;
      return {
        heading: 'Current Carry Settings',
        rows: [
          {
            label: 'Weekly Borrow Fees',
            value:
              metrics.weeklyCarry.borrowFeesPence > 0
                ? formatMoney(-metrics.weeklyCarry.borrowFeesPence, sym, { decimals: 0 })
                : formatMoney(0, sym, { decimals: 0 }),
          },
          {
            label: 'Weekly Margin Interest',
            value:
              metrics.weeklyCarry.marginInterestPence > 0
                ? formatMoney(-metrics.weeklyCarry.marginInterestPence, sym, { decimals: 0 })
                : formatMoney(0, sym, { decimals: 0 }),
          },
          {
            label: 'Margin Interest Rate',
            value:
              pack.mechanics.marginInterestAprPct > 0
                ? `${pack.mechanics.marginInterestAprPct}% APR on Cash Debit`
                : 'Disabled on this desk',
          },
        ],
      };

    case 'commission':
      return {
        heading: 'Active Desk Fee',
        rows: [
          {
            label: 'Commission Rate',
            value: `${pack.mechanics.commissionBps} bps (${(pack.mechanics.commissionBps / 100).toFixed(2)}%)`,
          },
        ],
      };

    case 'unit-nav':
    case 'quarterly-redemptions':
      if (!metrics) return null;
      return {
        heading: 'Desk Hurdle & Floor',
        rows: [
          {
            label: 'Current Unit NAV',
            value: `${metrics.navIndex.toFixed(1)} (${formatPercent(metrics.navReturnPct, { signed: true })})`,
          },
          {
            label: 'Quarterly Hurdle',
            value: formatPercent(pack.rules.quarterlyHurdlePct, { signed: true }),
          },
          {
            label: 'Shutdown Floor',
            value: `${pack.rules.shutdownFloorPct}% of starting capital`,
          },
          ...(pack.mechanics.enableRedemptions
            ? [
                {
                  label: 'Miss Redemption',
                  value: `${pack.rules.redemptionPctOnMiss}% of AUM withdrawn`,
                },
              ]
            : []),
        ],
      };

    default:
      return null;
  }
}
