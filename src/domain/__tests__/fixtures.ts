import {
  cashDebitPence,
  equityPence,
  estimateWeeklyCarry,
  gmvPence,
  grossLeverage,
  initialMarginRequiredPence,
  lmvPence,
  maintenanceMarginRequiredPence,
  marginCushionPct,
  singleStockLiquidationPrice,
  smvPence,
  type PortfolioState,
} from '../accounting';
import {
  parseScenarioPack,
  type ScenarioPack,
  type ScenarioPackInput,
} from '../schema/scenarioPack';

export function createFixturePackInput(
  overrides: Partial<ScenarioPackInput> = {},
): ScenarioPackInput {
  return {
    schemaVersion: 1,
    packId: 'desk-fixture-1',
    packVersion: '1.0.0',
    tierNumber: 1,
    title: 'Fixture Short Desk',
    subtitle: 'Test fixture scenario pack',
    description: 'Compact fixture pack for Phase 1 domain engine unit tests.',
    conceptsUnlocked: ['short-selling', 'margin-cushion', 'borrow-carry'],
    mechanics: {
      allowShorting: true,
      maxLeverage: 2.0,
      enableBorrowFees: true,
      enableDividends: true,
      enableSqueezes: true,
      enableRedemptions: true,
      commissionBps: 10,
      marginInterestAprPct: 8,
      liquidationSlippagePct: 4,
      liquidationTargetBufferPct: 5,
      ...overrides.mechanics,
    },
    uiUnlocks: {
      showMarginCushion: true,
      showBorrowBadges: true,
      showRegimeBanner: true,
      showCarryBreakdown: true,
      showRedemptionTracker: true,
      ...overrides.uiUnlocks,
    },
    rules: {
      totalWeeks: 26,
      startingCash: 100_000,
      currencySymbol: '£',
      initialMarginPct: 50,
      maintenanceMarginPct: 25,
      quarterlyHurdlePct: 3,
      redemptionPctOnMiss: 15,
      shutdownFloorPct: 20,
      ...overrides.rules,
    },
    marketModel: {
      regimeWeights: {
        grindUp: 0.35,
        chop: 0.3,
        riskOff: 0.25,
        squeezeMania: 0.1,
      },
      regimeStickiness: 0.65,
      minRegimeDurationWeeks: 2,
      ...overrides.marketModel,
    },
    companies: overrides.companies ?? [
      {
        id: 'hype-co',
        ticker: 'HYPE',
        name: 'Hyperion Cloud AI',
        sector: 'Technology',
        archetype: 'overvalued-hype',
        initialPrice: 100,
        weeklyDividend: 0,
        weeklyVolatilityPct: 12,
        beta: 1.8,
        baseBorrowRatePct: 18,
        squeezeRisk: 'high',
        summary: 'High-multiple growth story trading on narrative momentum.',
      },
      {
        id: 'cow-co',
        ticker: 'COW',
        name: 'Thames Utilities PLC',
        sector: 'Utilities',
        archetype: 'cash-cow',
        initialPrice: 50,
        weeklyDividend: 0.25,
        weeklyVolatilityPct: 4,
        beta: 0.6,
        baseBorrowRatePct: 2,
        squeezeRisk: 'none',
        summary: 'Steady regulated cash-flow generator with regular dividends.',
      },
      {
        id: 'sqz-co',
        ticker: 'SQZ',
        name: 'MemeRetail Holdings',
        sector: 'Consumer',
        archetype: 'crowded-short',
        initialPrice: 40,
        weeklyDividend: 0,
        weeklyVolatilityPct: 16,
        beta: 1.4,
        baseBorrowRatePct: 35,
        squeezeRisk: 'high',
        summary: 'Heavily shorted turnaround with tight float and HTB borrow.',
      },
      {
        id: 'def-co',
        ticker: 'DEF',
        name: 'Albion Pharma Group',
        sector: 'Healthcare',
        archetype: 'defensive',
        initialPrice: 80,
        weeklyDividend: 0.1,
        weeklyVolatilityPct: 5,
        beta: 0.5,
        baseBorrowRatePct: 1.5,
        squeezeRisk: 'low',
        summary: 'Defensive healthcare compounder with resilient margins.',
      },
    ],
    catalystPool: overrides.catalystPool ?? [
      {
        id: 'cat-sec-probe',
        targetArchetype: 'overvalued-hype',
        headline: 'Accounting Probe Disclosed',
        previewReport: 'Auditor flagged revenue recognition timing.',
        whyItMoved: 'Guidance cut following restatement warning.',
        priceShockRangePct: [-35, -15],
        borrowSpikeRangePct: [5, 15],
        telegraphWeeks: 1,
      },
      {
        id: 'cat-squeeze',
        targetArchetype: 'crowded-short',
        headline: 'Retail Call Buying Frenzy',
        previewReport: 'Short interest exceeds 40% of free float.',
        whyItMoved: 'Forced buy-ins drove a parabolic squeeze.',
        priceShockRangePct: [25, 65],
        borrowSpikeRangePct: [20, 60],
        telegraphWeeks: 1,
      },
    ],
    guaranteedCatalysts: overrides.guaranteedCatalysts ?? [
      {
        catalystId: 'cat-sec-probe',
        windowWeeks: [3, 6],
      },
    ],
    ...overrides,
  };
}

export function createFixturePack(
  overrides: Partial<ScenarioPackInput> = {},
): ScenarioPack {
  const parsed = parseScenarioPack(createFixturePackInput(overrides));
  if (!parsed.ok) {
    throw new Error(
      `Invalid fixture pack: ${parsed.errors.map((e) => `${e.path}: ${e.message}`).join('; ')}`,
    );
  }
  return parsed.data;
}

function assertCondition(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`Accounting invariant violated: ${message}`);
  }
}

export function assertAccountingInvariants(
  state: PortfolioState,
  pack: ScenarioPack,
): void {
  assertCondition(
    Number.isInteger(state.cashPence) && Number.isFinite(state.cashPence),
    `cashPence must be a finite integer (got ${state.cashPence})`,
  );

  const lmv = lmvPence(state);
  const smv = smvPence(state);
  const gmv = gmvPence(state);
  const equity = equityPence(state);
  const debit = cashDebitPence(state);
  const im = initialMarginRequiredPence(state, pack);
  const mm = maintenanceMarginRequiredPence(state, pack);
  const cushion = marginCushionPct(state, pack);
  const leverage = grossLeverage(state);
  const carry = estimateWeeklyCarry(state, pack);

  assertCondition(Number.isInteger(lmv) && lmv >= 0, `invalid lmv=${lmv}`);
  assertCondition(Number.isInteger(smv) && smv >= 0, `invalid smv=${smv}`);
  assertCondition(Number.isInteger(gmv) && gmv === lmv + smv, `invalid gmv=${gmv}`);
  assertCondition(Number.isInteger(equity), `non-integer equity=${equity}`);
  assertCondition(Number.isInteger(debit), `non-integer debit=${debit}`);
  assertCondition(Number.isInteger(im) && im >= 0, `invalid im=${im}`);
  assertCondition(Number.isInteger(mm) && mm >= 0, `invalid mm=${mm}`);

  // Core single-ledger prime brokerage identities
  assertCondition(
    equity === state.cashPence + lmv - smv,
    `equity (${equity}) !== cash (${state.cashPence}) + lmv (${lmv}) - smv (${smv})`,
  );
  assertCondition(
    debit === Math.max(0, smv - state.cashPence),
    `cashDebit (${debit}) !== max(0, smv (${smv}) - cash (${state.cashPence}))`,
  );

  if (gmv === 0) {
    assertCondition(cushion === null, `expected null cushion at zero GMV, got ${cushion}`);
    assertCondition(leverage === 0, `expected 0 leverage at zero GMV, got ${leverage}`);
  } else {
    assertCondition(
      cushion !== null && Number.isFinite(cushion),
      `invalid marginCushionPct=${cushion}`,
    );
    if (equity <= 0) {
      assertCondition(leverage === null, `expected null leverage when equity <= 0, got ${leverage}`);
    } else {
      assertCondition(
        leverage !== null && Number.isFinite(leverage),
        `invalid grossLeverage=${leverage}`,
      );
    }
  }

  assertCondition(
    carry.totalCarryCostPence ===
      carry.marginInterestPence + carry.borrowFeesPence,
    `carry total mismatch`,
  );
  assertCondition(
    carry.marginInterestPence >= 0 && carry.borrowFeesPence >= 0,
    `negative carry fee`,
  );

  for (const [ticker, pos] of Object.entries(state.positions)) {
    assertCondition(
      pos.shares !== 0 && Number.isInteger(pos.shares),
      `invalid shares for ${ticker}: ${pos.shares}`,
    );
    assertCondition(
      Number.isInteger(pos.avgEntryPricePence) && pos.avgEntryPricePence > 0,
      `invalid avgEntryPricePence for ${ticker}: ${pos.avgEntryPricePence}`,
    );
    assertCondition(
      Number.isInteger(pos.realizedPnlPence),
      `non-integer realizedPnlPence for ${ticker}: ${pos.realizedPnlPence}`,
    );

    const liq = singleStockLiquidationPrice(state, pack, ticker);
    if (liq !== null) {
      assertCondition(
        Number.isInteger(liq) && liq > 0,
        `invalid singleStockLiquidationPrice for ${ticker}: ${liq}`,
      );
    }
  }
}
