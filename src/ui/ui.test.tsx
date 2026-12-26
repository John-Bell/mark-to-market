// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import '@testing-library/jest-dom/vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { createDefaultProfile, MarkToMarketDB } from '../db';
import { executeTrade } from '../domain/accounting';
import { computeRunSummary, createRun } from '../domain/engine';
import type { RunState, WeekReport } from '../domain/engine/types';
import {
  parseScenarioPack,
  type ScenarioPack,
} from '../domain/schema/scenarioPack';
import { createGameStore } from '../store/gameStore';
import {
  selectMarketRows,
  selectPortfolioMetrics,
  selectPositionCards,
} from '../store/selectors';
import { TradeDrawer } from './modals/TradeDrawer';
import { TurnResolutionModal } from './modals/TurnResolutionModal';
import { BookScreen } from './screens/BookScreen';
import { MarketScreen } from './screens/MarketScreen';
import { TopHud } from './components/TopHud';

afterEach(() => {
  cleanup();
});

function makeDollarTenWeekPack(overrides?: Partial<ScenarioPack>): ScenarioPack {
  const raw = {
    schemaVersion: 1,
    packId: 'us-custom-10w',
    packVersion: '1.0.0',
    tierNumber: 1,
    title: 'US Short Sprint',
    subtitle: '10-week USD prime desk',
    description: 'Custom USD scenario with 10 weeks and dividends.',
    conceptsUnlocked: ['custom-usd'],
    mechanics: {
      allowShorting: true,
      maxLeverage: 2.5,
      enableBorrowFees: true,
      enableDividends: true,
      enableSqueezes: true,
      enableRedemptions: true,
      commissionBps: 10,
      marginInterestAprPct: 8,
      liquidationSlippagePct: 4,
      liquidationTargetBufferPct: 5,
    },
    uiUnlocks: {
      showMarginCushion: true,
      showBorrowBadges: true,
      showRegimeBanner: true,
      showCarryBreakdown: true,
      showRedemptionTracker: true,
    },
    rules: {
      totalWeeks: 10,
      startingCash: 100000,
      currencySymbol: '$',
      initialMarginPct: 40,
      maintenanceMarginPct: 25,
      quarterlyHurdlePct: 3.0,
      redemptionPctOnMiss: 20,
      shutdownFloorPct: 50,
    },
    marketModel: {
      regimeWeights: {
        grindUp: 0.35,
        chop: 0.3,
        riskOff: 0.2,
        squeezeMania: 0.15,
      },
      regimeStickiness: 0.6,
      minRegimeDurationWeeks: 2,
    },
    companies: [
      {
        id: 'acme-cloud',
        ticker: 'ACME',
        name: 'Acme Cloud Corp',
        sector: 'Software',
        archetype: 'overvalued-hype',
        initialPrice: 100,
        weeklyDividend: 0,
        weeklyVolatilityPct: 6.0,
        beta: 1.4,
        baseBorrowRatePct: 26,
        squeezeRisk: 'high',
        summary: 'High-multiple software company.',
      },
      {
        id: 'hudson-util',
        ticker: 'HDSN',
        name: 'Hudson Utilities Inc',
        sector: 'Utilities',
        archetype: 'cash-cow',
        initialPrice: 50,
        weeklyDividend: 1.5,
        weeklyVolatilityPct: 2.5,
        beta: 0.6,
        baseBorrowRatePct: 4,
        squeezeRisk: 'none',
        summary: 'Steady cash-flow dividend payer.',
      },
    ],
    catalystPool: [
      {
        id: 'acme-squeeze',
        targetArchetype: 'overvalued-hype',
        headline: 'Buyout Speculation Squeeze',
        previewReport: 'Prime desk sees crowded short borrow tightening.',
        whyItMoved: 'Surprise buyout rumors forced crowded shorts to cover.',
        priceShockRangePct: [20, 35],
        borrowSpikeRangePct: [10, 20],
        isSqueeze: true,
        telegraphWeeks: 1,
      },
    ],
    ...overrides,
  };

  const parsed = parseScenarioPack(raw);
  if (!parsed.ok) {
    throw new Error(
      `Invalid test pack: ${parsed.errors.map((e) => e.message).join(', ')}`,
    );
  }
  return parsed.data;
}

describe('Phase 4 UI Verification Suite', () => {
  it('renders non-GBP ($) and non-52-week (10w) custom pack dynamically without leaking £ or / 52', async () => {
    const testDb = new MarkToMarketDB(`mtm-ui-test-${Date.now()}-1`);
    const store = createGameStore(testDb);
    const usdPack = makeDollarTenWeekPack();

    await store.getState().hydrate();
    const importRes = await store
      .getState()
      .importCustomPack(JSON.stringify(usdPack));
    expect(importRes.ok).toBe(true);

    const started = await store.getState().startNewRun(usdPack.packId, 'usd-seed');
    expect(started.ok).toBe(true);

    const { container } = render(
      <App storeHook={store} skipAutoHydrate />,
    );

    // Top HUD uses $ and Week 1 / 10
    expect(screen.getByText('$100,000')).toBeInTheDocument();
    expect(screen.getByText('Week 1 / 10')).toBeInTheDocument();

    // Check Market, Book, and Desk tabs never leak literal £ or / 52
    for (const tabLabel of ['Market', 'Book', 'Desk']) {
      fireEvent.click(screen.getByRole('tab', { name: tabLabel }));
      expect(container.textContent).not.toContain('£');
      expect(container.textContent).not.toContain('/ 52');
      expect(container.textContent).not.toContain('/52');
      expect(container.textContent).not.toContain('NaN');
    }

    await testDb.delete();
  });

  it('Home renders active run cards strictly from packSnapshot even after deleting the custom pack', async () => {
    const testDb = new MarkToMarketDB(`mtm-ui-test-${Date.now()}-2`);
    const store = createGameStore(testDb);
    const usdPack = makeDollarTenWeekPack({
      packId: 'ephemeral-custom-pack',
      title: 'Ephemeral USD Desk',
    });

    await store.getState().hydrate();
    await store.getState().importCustomPack(JSON.stringify(usdPack));
    const started = await store
      .getState()
      .startNewRun(usdPack.packId, 'snapshot-seed');
    expect(started.ok).toBe(true);

    // Return to Home and delete the custom pack from IndexedDB
    store.getState().closeActiveView();
    await store.getState().removeCustomPack(usdPack.packId);
    expect(store.getState().customPacks).toHaveLength(0);

    render(<App storeHook={store} skipAutoHydrate />);

    // Active run card still displays packSnapshot title, $, and Wk 1/10
    const activeSection = screen.getByRole('region', { name: 'Active Runs' });
    expect(within(activeSection).getByText('Ephemeral USD Desk')).toBeInTheDocument();
    expect(within(activeSection).getByText('Wk 1/10')).toBeInTheDocument();
    expect(within(activeSection).getByText('$100,000')).toBeInTheDocument();

    // Resuming works seamlessly from packSnapshot
    fireEvent.click(within(activeSection).getByRole('button', { name: /Resume Desk/i }));
    await waitFor(() => {
      expect(screen.getByText('Week 1 / 10')).toBeInTheDocument();
    });

    await testDb.delete();
  });

  it('Book displays "Ex-Div This Turn" and Violet short accent with green profit P&L distinct from crimson loss', () => {
    const pack = makeDollarTenWeekPack();
    const baseRun = createRun(pack, 'book-seed', 'run-book');

    // Open a SHORT on ACME at $100 and a LONG on HDSN at $50
    const shortRes = executeTrade(baseRun.portfolio, pack, {
      ticker: 'ACME',
      deltaShares: -200,
    });
    expect(shortRes.ok).toBe(true);
    if (!shortRes.ok) return;

    const longRes = executeTrade(shortRes.state, pack, {
      ticker: 'HDSN',
      deltaShares: 100,
    });
    expect(longRes.ok).toBe(true);
    if (!longRes.ok) return;

    // Drop ACME to $85 so the SHORT is profitable (+$3,000), drop HDSN to $45 so LONG is at a loss (-$500)
    const runWithPrices: RunState = {
      ...baseRun,
      portfolio: {
        ...longRes.state,
        pricesPence: {
          ...longRes.state.pricesPence,
          ACME: 8500,
          HDSN: 4500,
        },
      },
      dividendSchedule: {
        ...baseRun.dividendSchedule,
        HDSN: {
          exDivNextWeek: true,
          upcomingDividendPence: 150,
          nextExDivWeek: 1,
          cadenceWeeks: 4,
        },
      },
    };

    const metrics = selectPortfolioMetrics(runWithPrices, pack);
    const positions = selectPositionCards(runWithPrices, pack);

    render(
      <BookScreen
        metrics={metrics}
        positions={positions}
        pack={pack}
        onSelectTicker={vi.fn()}
        onGoToMarket={vi.fn()}
      />,
    );

    // Exact label "Ex-Div This Turn" (never "Ex-Div Next Wk")
    expect(screen.getByText('Ex-Div This Turn')).toBeInTheDocument();
    expect(screen.queryByText(/Ex-Div Next Wk/i)).not.toBeInTheDocument();

    // Profitable SHORT card: Violet left accent bar (border-l-short) + green profit P&L (text-profit)
    const shortCard = screen
      .getByText('ACME')
      .closest('button[data-position-side="short"]');
    expect(shortCard).not.toBeNull();
    expect(shortCard).toHaveClass('border-l-short');
    const shortPnl = within(shortCard as HTMLElement).getByText('+$3,000');
    expect(shortPnl.parentElement).toHaveClass('text-profit');
    expect(shortPnl.parentElement).not.toHaveClass('text-danger');

    // Losing LONG card: Emerald left accent bar (border-l-long) + crimson loss P&L (text-danger)
    const longCard = screen
      .getByText('HDSN')
      .closest('button[data-position-side="long"]');
    expect(longCard).not.toBeNull();
    expect(longCard).toHaveClass('border-l-long');
    const longPnl = within(longCard as HTMLElement).getByText('-$500');
    expect(longPnl.parentElement).toHaveClass('text-danger');
  });

  it('Trade Drawer displays Cover / Close for held positions and separates Ex-Div This Turn from Weekly Carry', () => {
    const pack = makeDollarTenWeekPack();
    const baseRun = createRun(pack, 'drawer-seed', 'run-drawer');

    // Hold SHORT 100 HDSN while HDSN is Ex-Div This Turn ($1.50/sh -> -$150.00 dividend debit)
    const shortRes = executeTrade(baseRun.portfolio, pack, {
      ticker: 'HDSN',
      deltaShares: -100,
    });
    expect(shortRes.ok).toBe(true);
    if (!shortRes.ok) return;

    const runWithExDiv: RunState = {
      ...baseRun,
      portfolio: shortRes.state,
      dividendSchedule: {
        ...baseRun.dividendSchedule,
        HDSN: {
          exDivNextWeek: true,
          upcomingDividendPence: 150,
          nextExDivWeek: 1,
          cadenceWeeks: 4,
        },
      },
    };

    render(
      <TradeDrawer
        ticker="HDSN"
        run={runWithExDiv}
        pack={pack}
        profile={createDefaultProfile()}
        isSaving={false}
        onClose={vi.fn()}
        onSubmitTrade={vi.fn().mockResolvedValue({ ok: true })}
        onDismissNudge={vi.fn()}
      />,
    );

    // Held banner and Cover / Close button
    expect(screen.getByText(/SHORT 100/i)).toBeInTheDocument();
    const coverBtn = screen.getByRole('button', { name: 'Cover / Close' });
    expect(coverBtn).toBeInTheDocument();

    // Ex-Div This Turn is rendered in its own row separate from Weekly Carry
    const exDivRow = screen.getByTestId('trade-preview-ex-div');
    expect(within(exDivRow).getByText('Ex-Div This Turn')).toBeInTheDocument();
    expect(within(exDivRow).getByText('-$150.00')).toBeInTheDocument();
    expect(screen.getByText('Weekly Carry')).toBeInTheDocument();

    // Tapping Cover / Close sets exact flattening shares (100) and updates CTA to Confirm Cover
    fireEvent.click(coverBtn);
    expect(
      screen.getByRole('button', { name: 'Confirm Cover · 100 Shares' }),
    ).toBeEnabled();
    // Covering flattens the short so upcoming Ex-Div obligation becomes $0.00
    expect(within(exDivRow).getByText('$0.00')).toBeInTheDocument();
  });

  it('Empty Book and flat marginCushionPct === null render cleanly with no NaN', () => {
    const pack = makeDollarTenWeekPack();
    const flatRun = createRun(pack, 'flat-seed', 'run-flat');
    const metrics = selectPortfolioMetrics(flatRun, pack);
    expect(metrics.marginCushionPct).toBeNull();

    const { container } = render(
      <>
        <TopHud
          metrics={metrics}
          week={flatRun.week}
          status={flatRun.status}
          pack={pack}
          isSaving={false}
          onBackToDesks={vi.fn()}
          onNextWeek={vi.fn()}
        />
        <BookScreen
          metrics={metrics}
          positions={[]}
          pack={pack}
          onSelectTicker={vi.fn()}
          onGoToMarket={vi.fn()}
        />
      </>,
    );

    expect(screen.getByText('Margin Cushion: No Exposure')).toBeInTheDocument();
    expect(screen.getByText('Flat Book')).toBeInTheDocument();
    expect(screen.getByText('Book is Flat')).toBeInTheDocument();
    expect(container.textContent).not.toContain('NaN');
  });

  it('Liquidation Autopsy and Run End modals display accurate autopsy and scorecard fields', () => {
    const pack = makeDollarTenWeekPack();
    const baseRun = createRun(pack, 'autopsy-seed', 'run-autopsy');

    const autopsyReport: WeekReport = {
      week: 6,
      regimeBefore: 'squeezeMania',
      regimeAfter: 'squeezeMania',
      regimeChanged: false,
      marketFactorPct: 2.1,
      carry: {
        marginInterestPence: 12000,
        borrowFeesPence: 43500,
        dividendsReceivedPence: 0,
        dividendsPaidPence: 0,
        netCashDeltaPence: -55500,
        byTicker: {},
      },
      catalystsResolved: [
        {
          instanceId: 'cat-1',
          catalystId: 'acme-squeeze',
          companyId: 'acme-cloud',
          ticker: 'ACME',
          headline: 'Buyout Speculation Squeeze',
          whyItMoved: 'Surprise buyout rumors forced crowded shorts to cover.',
          week: 6,
          shockPct: 38.2,
          borrowSpikePct: 15,
          isSqueeze: true,
          guaranteed: false,
        },
      ],
      newlyTelegraphedCatalysts: [],
      liquidations: [
        {
          ticker: 'ACME',
          side: 'short',
          sharesClosed: 180,
          marketPricePence: 13800,
          fillPricePence: 14352,
          slippageCostPence: 99360,
          realizedPnlPence: -783360,
          reason: 'Forced short cover to restore maintenance margin buffer',
        },
      ],
      totalLiquidationSlippagePence: 99360,
      redemptionEvent: null,
      equityBeforePence: 9500000,
      preFlowEquityPence: 2140000,
      postFlowEquityPence: 2140000,
      equityAfterPence: 2140000,
      equityDeltaPence: -7360000,
      navIndex: 21.4,
      weeklyNavReturnPct: -77.47,
      marginCushionBeforePct: 11.2,
      marginCushionAfterPct: 6.4,
      topMovers: [
        {
          ticker: 'ACME',
          previousPricePence: 10000,
          newPricePence: 13800,
          returnPct: 38.0,
          previousBorrowRateAprPct: 26,
          newBorrowRateAprPct: 41,
        },
      ],
      statusAfter: 'active',
      terminationReason: null,
    };

    const { rerender } = render(
      <TurnResolutionModal
        report={autopsyReport}
        run={{ ...baseRun, week: 7, liquidationCount: 1 }}
        pack={pack}
        summary={null}
        isSaving={false}
        onContinue={vi.fn()}
        onReplay={vi.fn()}
        onBackToDesks={vi.fn()}
      />,
    );

    expect(
      screen.getByText('Forced Partial Liquidation — Week 6'),
    ).toBeInTheDocument();
    expect(screen.getByText(/-\$555 \(Borrow \+ Margin Interest\)/)).toBeInTheDocument();
    expect(
      screen.getAllByText(/Surprise buyout rumors forced crowded shorts to cover\./).length,
    ).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/180 shares/)).toBeInTheDocument();
    expect(screen.getByText(/\$143\.52 \(4% slippage\)/)).toBeInTheDocument();
    expect(
      screen.getByText(/Post-Liquidation Cushion: 6\.4% · Fund Alive/),
    ).toBeInTheDocument();

    // Now render Terminal Run End (won) modal and verify scorecard & actions
    const wonRun: RunState = {
      ...baseRun,
      week: 10,
      weeksCompleted: 10,
      status: 'won',
      navIndex: 118.5,
      navHistory: [100, 102, 105, 108, 111, 113, 114, 116, 117, 118, 118.5],
      maxDrawdownPct: 4.2,
      liquidationCount: 1,
    };
    const wonSummary = computeRunSummary(wonRun, pack);
    const wonReport: WeekReport = {
      ...autopsyReport,
      week: 10,
      liquidations: [],
      statusAfter: 'won',
      terminationReason: null,
    };

    rerender(
      <TurnResolutionModal
        report={wonReport}
        run={wonRun}
        pack={pack}
        summary={wonSummary}
        isSaving={false}
        onContinue={vi.fn()}
        onReplay={vi.fn()}
        onBackToDesks={vi.fn()}
      />,
    );

    expect(screen.getByText(`Grade ${wonSummary.grade}`)).toBeInTheDocument();
    expect(screen.getByText(/Total NAV Return/i)).toBeInTheDocument();
    expect(screen.getByText(/Max Drawdown/i)).toBeInTheDocument();
    expect(screen.getByText(/-4\.2%/)).toBeInTheDocument();
    expect(screen.getByText(/Forced Liquidations/i)).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Replay (New Seed)' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Back to Desks' }),
    ).toBeInTheDocument();
  });

  it('MarketScreen & TradeDrawer display sector (never raw archetypes), neutral Event Pending badge, previewReport clue, and neutral 0.0% pill', () => {
    const pack = makeDollarTenWeekPack();
    const baseRun = createRun(pack, 'market-polish-seed', 'run-polish');

    const fullPreviewText =
      'Channel checks flag softening enterprise renewals ahead of next week earnings release.';

    // Set ACME with a non-squeeze pending catalyst and a positive move,
    // and set HDSN flat (last two history points equal -> 0.0% change).
    const runWithSignals: RunState = {
      ...baseRun,
      priceHistoryPence: {
        ...baseRun.priceHistoryPence,
        ACME: [9100, 9200, 9300, 9400, 9500, 9600, 9500, 10000],
        HDSN: [5000, 5000, 5000, 5000, 5000, 5000, 5000, 5000],
      },
      pendingCatalysts: [
        {
          instanceId: 'cat-acme-update',
          catalystId: 'acme-update',
          companyId: 'acme-cloud',
          ticker: 'ACME',
          headline: 'Enterprise Billings Check',
          previewReport: fullPreviewText,
          whyItMoved: 'Billings fell short of consensus.',
          telegraphedWeek: 1,
          fireWeek: 2,
          isSqueeze: false,
          priceShockRangePct: [-20, -10],
          guaranteed: false,
        },
      ],
    };

    const rows = selectMarketRows(runWithSignals, pack);
    const { container: marketContainer } = render(
      <MarketScreen
        rows={rows}
        currentRegime={runWithSignals.currentRegime}
        pack={pack}
        onSelectTicker={vi.fn()}
        showEventNudge
        onDismissEventNudge={vi.fn()}
      />,
    );

    expect(screen.getByTestId('event-pending-nudge')).toBeInTheDocument();

    // Displays sectors instead of raw internal archetype verdict labels
    expect(screen.getByText('Software')).toBeInTheDocument();
    expect(screen.getByText('Utilities')).toBeInTheDocument();
    expect(marketContainer.textContent).not.toContain('Overvalued Hype');
    expect(marketContainer.textContent).not.toContain('Cash-Cow');
    expect(marketContainer.textContent).not.toContain('Crowded Short');

    // Non-squeeze catalyst renders amber "Event Pending · Wk 2" (never crimson "Catalyst Alert")
    const eventBadge = screen.getByText('Event Pending · Wk 2');
    expect(eventBadge).toBeInTheDocument();
    expect(eventBadge).toHaveClass('bg-caution-container');
    expect(eventBadge).not.toHaveClass('bg-danger-container');
    expect(screen.queryByText('Catalyst Alert')).not.toBeInTheDocument();

    // Concise headline appears on the Market card; full previewReport lives in TradeDrawer (never leaking whyItMoved)
    expect(screen.getByText('Enterprise Billings Check')).toBeInTheDocument();
    expect(screen.queryByText(fullPreviewText)).not.toBeInTheDocument();
    expect(marketContainer.textContent).not.toContain(
      'Billings fell short of consensus.',
    );

    // Flat 0.0% renders without '+' in muted slate (never emerald profit pill)
    const flatPill = screen.getByText('0.0%');
    expect(flatPill).toBeInTheDocument();
    expect(flatPill).toHaveClass('bg-surface-elevated', 'text-on-surface-muted');
    expect(flatPill).not.toHaveClass('bg-profit-container');
    expect(screen.queryByText('+0.0%')).not.toBeInTheDocument();

    // Events filter pill reflects the active event count
    expect(screen.getByRole('tab', { name: 'Events (1)' })).toBeInTheDocument();

    cleanup();

    // Sparkline color reflects its own plotted multi-week trend even when the final 1W tick opposes it
    const divergentRun: RunState = {
      ...baseRun,
      priceHistoryPence: {
        ...baseRun.priceHistoryPence,
        // 8-week downtrend (120 -> 100) with a +2% bounce on the last step
        ACME: [12000, 11800, 11400, 11000, 10600, 10200, 9800, 10000],
        // 8-week uptrend (40 -> 50) with a -2% dip on the last step
        HDSN: [4000, 4200, 4400, 4600, 4800, 5000, 5100, 5000],
      },
    };
    const divergentRows = selectMarketRows(divergentRun, pack);
    render(
      <MarketScreen
        rows={divergentRows}
        currentRegime={divergentRun.currentRegime}
        pack={pack}
        onSelectTicker={vi.fn()}
      />,
    );

    const acmeCard = screen.getByText('ACME').closest('button')!;
    const acmeSparkline = acmeCard.querySelector('svg[data-direction]')!;
    expect(acmeSparkline).toHaveAttribute('data-direction', 'negative');
    expect(acmeSparkline.querySelector('polyline')).toHaveAttribute(
      'stroke',
      '#F43F5E',
    );

    const hdsnCard = screen.getByText('HDSN').closest('button')!;
    const hdsnSparkline = hdsnCard.querySelector('svg[data-direction]')!;
    expect(hdsnSparkline).toHaveAttribute('data-direction', 'positive');
    expect(hdsnSparkline.querySelector('polyline')).toHaveAttribute(
      'stroke',
      '#22C55E',
    );

    cleanup();

    // TradeDrawer displays sector + observable stats and full previewReport without raw archetype or whyItMoved
    const { container: drawerContainer } = render(
      <TradeDrawer
        ticker="ACME"
        run={runWithSignals}
        pack={pack}
        profile={createDefaultProfile()}
        isSaving={false}
        onClose={vi.fn()}
        onSubmitTrade={vi.fn().mockResolvedValue({ ok: true })}
        onDismissNudge={vi.fn()}
      />,
    );

    expect(screen.getByText('Software')).toBeInTheDocument();
    expect(screen.getByText('Beta 1.4')).toBeInTheDocument();
    expect(drawerContainer.textContent).not.toContain('Overvalued Hype');
    expect(drawerContainer.textContent).not.toContain(
      'Billings fell short of consensus.',
    );

    const previewBox = screen.getByTestId('trade-drawer-catalyst-preview');
    expect(within(previewBox).getByText(/Event Pending · Week 2/)).toBeInTheDocument();
    expect(within(previewBox).getByText('Enterprise Billings Check')).toBeInTheDocument();
    expect(within(previewBox).getByText(fullPreviewText)).toBeInTheDocument();

    // TradeDrawer surfaces the company's fundamental summary blurb
    expect(screen.getByTestId('trade-drawer-company-summary')).toHaveTextContent(
      'High-multiple software company.',
    );
  });

  it('surfaces Desk Briefing on first launch, tap-to-define sheets with live book context, and short ledger note without currency leaks', async () => {
    const testDb = new MarkToMarketDB(`mtm-ui-test-${Date.now()}-3`);
    const store = createGameStore(testDb);
    const usdPack = makeDollarTenWeekPack({
      packId: 'usd-primer-pack',
      title: 'USD Primer Desk',
      description: 'Learn shorting and carry on a USD prime desk.',
      mechanics: {
        allowShorting: true,
        maxLeverage: 1.0,
        enableBorrowFees: false,
        enableDividends: false,
        enableSqueezes: false,
        enableRedemptions: false,
        commissionBps: 10,
        marginInterestAprPct: 0,
        liquidationSlippagePct: 4,
        liquidationTargetBufferPct: 5,
      },
    });

    await store.getState().hydrate();
    const imported = await store
      .getState()
      .importCustomPack(JSON.stringify(usdPack));
    expect(imported.ok).toBe(true);

    render(<App storeHook={store} skipAutoHydrate />);

    // Home screen surfaces pack description and Home Primer button
    expect(
      screen.getByText('Learn shorting and carry on a USD prime desk.'),
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole('button', { name: 'Desk Primer & Glossary' }),
    );
    expect(screen.getByTestId('desk-guide-sheet')).toBeInTheDocument();
    expect(screen.getByText('How Mark to Market Works')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Close Primer' }));

    // Starting a desk for the first time shows Desk Briefing with active concepts only
    fireEvent.click(screen.getByRole('button', { name: /USD Primer Desk/i }));
    const briefing = await screen.findByTestId('desk-guide-sheet');
    expect(within(briefing).getByText('Desk Briefing')).toBeInTheDocument();
    expect(
      within(briefing).getByText('Learn shorting and carry on a USD prime desk.'),
    ).toBeInTheDocument();
    // Squeezes & Redemptions are disabled in this pack so they shouldn't appear in Active Concepts
    const activeConcepts = within(briefing).getByRole('region', {
      name: 'Concepts Active on This Desk',
    });
    expect(
      within(activeConcepts).getByText('Short Selling (SHORT)'),
    ).toBeInTheDocument();
    expect(activeConcepts.textContent).not.toContain('Short Squeeze');
    expect(activeConcepts.textContent).not.toContain('Quarterly LP Review');
    expect(briefing.textContent).not.toContain('£');

    fireEvent.click(within(briefing).getByRole('button', { name: 'Start Trading' }));
    await waitFor(() => {
      expect(screen.queryByTestId('desk-guide-sheet')).not.toBeInTheDocument();
    });

    // Tapping a stock opens TradeDrawer with company summary + tap-to-define Beta pill
    fireEvent.click(screen.getByRole('button', { name: /ACME/i }));
    expect(screen.getByTestId('trade-drawer-company-summary')).toHaveTextContent(
      'High-multiple software company.',
    );

    fireEvent.click(screen.getByRole('button', { name: /Beta 1\.4/i }));
    const betaSheet = screen.getByTestId('term-definition-sheet');
    expect(within(betaSheet).getByText('Beta')).toBeInTheDocument();
    expect(betaSheet.textContent).not.toContain('£');
    fireEvent.click(within(betaSheet).getByRole('button', { name: 'Got It' }));

    // Open a short position on ACME so Book shows the one-time short ledger note & live math
    fireEvent.click(screen.getByRole('tab', { name: 'SHORT' }));
    fireEvent.click(screen.getByRole('button', { name: '25%' }));
    fireEvent.click(screen.getByRole('button', { name: /Confirm Short/i }));

    await waitFor(() => {
      expect(screen.queryByLabelText('Close trade drawer')).not.toBeInTheDocument();
    });

    // Switch to Book tab: verify short-ledger note and live Ledger Cash explanation
    fireEvent.click(screen.getByRole('tab', { name: 'Book' }));
    expect(screen.getByTestId('short-ledger-nudge')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Ledger Cash' }));
    const cashSheet = screen.getByTestId('term-definition-sheet');
    expect(within(cashSheet).getByText('Your Book Right Now')).toBeInTheDocument();
    expect(cashSheet.textContent).toContain('$');
    expect(cashSheet.textContent).not.toContain('£');
    fireEvent.click(within(cashSheet).getByRole('button', { name: 'Got It' }));

    // Switch to Desk tab: verify AUM (Equity) uses exact whole-currency matching TopHud (not compact $100.0k)
    fireEvent.click(screen.getByRole('tab', { name: 'Desk' }));
    expect(screen.getAllByText('$99,975').length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText('Hurdle +3.0% (Wk 1+)')).toBeInTheDocument();

    // TopHud ? button reopens Desk Guide anytime
    fireEvent.click(screen.getByRole('button', { name: 'Desk Guide' }));
    expect(screen.getByTestId('desk-guide-sheet')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Back to Desk' }));

    // Returning to Home and turning off Inline Term Hints disables inline tap-to-define triggers
    fireEvent.click(screen.getByRole('button', { name: 'Back to Desks' }));
    fireEvent.click(screen.getByRole('button', { name: 'Desk Settings' }));
    const inlineHintsToggle = screen.getByRole('checkbox', {
      name: /Inline Term Hints/i,
    });
    expect(inlineHintsToggle).toBeChecked();
    fireEvent.click(inlineHintsToggle);
    await waitFor(() => {
      expect(store.getState().profile.settings.inlineTermHintsEnabled).toBe(false);
    });
    fireEvent.click(screen.getByRole('button', { name: 'Close settings' }));

    // Resume run and verify inline term buttons are gone while ? Desk Guide remains available
    fireEvent.click(screen.getByRole('button', { name: /Resume Desk/i }));
    await waitFor(() => {
      expect(screen.getByText('Week 1 / 10')).toBeInTheDocument();
    });
    expect(document.querySelectorAll('[data-term-id]').length).toBe(0);
    expect(
      screen.getByRole('button', { name: 'Desk Guide' }),
    ).toBeInTheDocument();

    await testDb.delete();
  });

  it('renders borrow-rate trend indicators on Market, Book, and TradeDrawer when borrow jumps or eases (>= 2 pts)', () => {
    const pack = makeDollarTenWeekPack({
      mechanics: {
        allowShorting: true,
        maxLeverage: 2.5,
        enableBorrowFees: true,
        enableDividends: false,
        enableSqueezes: true,
        enableRedemptions: false,
        commissionBps: 10,
        marginInterestAprPct: 8,
        liquidationSlippagePct: 4,
        liquidationTargetBufferPct: 5,
      },
      uiUnlocks: {
        showMarginCushion: true,
        showBorrowBadges: true,
        showRegimeBanner: true,
        showCarryBreakdown: true,
        showRedemptionTracker: false,
      },
    });
    const baseRun = createRun(pack, 'borrow-trend-ui-seed', 'run-borrow-trend');

    // ACME jumps +12 pts (26 -> 38 HTB sharp spike), HDSN rises +4 pts (4 -> 8 GC creep)
    const spikedRun: RunState = {
      ...baseRun,
      portfolio: {
        ...baseRun.portfolio,
        borrowRatesAprPct: {
          ...baseRun.portfolio.borrowRatesAprPct,
          ACME: 38,
          HDSN: 8,
        },
        positions: {
          ACME: {
            shares: -100,
            avgEntryPricePence: 10_000,
            realizedPnlPence: 0,
          },
          HDSN: {
            shares: -100,
            avgEntryPricePence: 5_000,
            realizedPnlPence: 0,
          },
        },
      },
    };

    const marketRows = selectMarketRows(spikedRun, pack);
    render(
      <MarketScreen
        rows={marketRows}
        currentRegime={spikedRun.currentRegime}
        pack={pack}
        onSelectTicker={vi.fn()}
      />,
    );

    expect(screen.getByTestId('borrow-trend-ACME')).toHaveTextContent('↑+12');
    expect(screen.getByTestId('borrow-trend-HDSN')).toHaveTextContent('↑+4');
    cleanup();

    // BookScreen shows trend on both HTB shorts and GC shorts whose borrow is climbing
    const positions = selectPositionCards(spikedRun, pack);
    const metrics = selectPortfolioMetrics(spikedRun, pack);
    render(
      <BookScreen
        metrics={metrics}
        positions={positions}
        pack={pack}
        onSelectTicker={vi.fn()}
        onGoToMarket={vi.fn()}
      />,
    );

    expect(screen.getByTestId('book-borrow-trend-ACME')).toHaveTextContent('↑+12');
    expect(screen.getByTestId('book-borrow-trend-HDSN')).toHaveTextContent('↑+4');
    cleanup();

    // TradeDrawer displays the borrow trend inline on the APR pill
    render(
      <TradeDrawer
        ticker="ACME"
        run={spikedRun}
        pack={pack}
        profile={createDefaultProfile()}
        isSaving={false}
        onClose={vi.fn()}
        onSubmitTrade={vi.fn().mockResolvedValue({ ok: true })}
        onDismissNudge={vi.fn()}
      />,
    );

    expect(screen.getByTestId('trade-drawer-borrow-trend')).toHaveTextContent(
      '↑+12',
    );
    cleanup();

    // Sub-2pt drift noise is suppressed cleanly
    const noisyRun: RunState = {
      ...baseRun,
      portfolio: {
        ...baseRun.portfolio,
        borrowRatesAprPct: {
          ...baseRun.portfolio.borrowRatesAprPct,
          ACME: 26.6,
          HDSN: 3.7,
        },
      },
    };
    render(
      <MarketScreen
        rows={selectMarketRows(noisyRun, pack)}
        currentRegime={noisyRun.currentRegime}
        pack={pack}
        onSelectTicker={vi.fn()}
      />,
    );
    expect(screen.queryByTestId('borrow-trend-ACME')).not.toBeInTheDocument();
    expect(screen.queryByTestId('borrow-trend-HDSN')).not.toBeInTheDocument();
  });
});
