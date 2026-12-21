import {
  majorToPence,
  normalizeZero,
  roundPct2,
  roundPence,
} from '../accounting/money';
import { createRng, nextFloat, nextRange, type RngState } from '../rng';
import type {
  CompanyArchetype,
  CompanyDefinition,
  MarketRegime,
  ScenarioPack,
} from '../schema/scenarioPack';
import { resolveCatalystsForWeek } from './catalysts';
import { getRegimeProfile } from './regimes';
import type {
  MarketTickResult,
  PendingCatalyst,
  TickerDividendInfo,
  TickerMoveDetail,
} from './types';

export const MIN_PRICE_PENCE = 10; // £0.10 strict floor
export const INITIAL_HISTORY_PRIOR_WEEKS = 7;
const MAX_PRICE_MULTIPLIER = 10; // Caps runaway compounding over multi-year runs
const MIN_BORROW_APR_PCT = 0.5;
const MAX_BORROW_APR_PCT = 95;

const ARCHETYPE_WEEKLY_DRIFT_PCT: Readonly<Record<CompanyArchetype, number>> = {
  'overvalued-hype': -0.08,
  'cash-cow': 0.08,
  cyclical: 0.0,
  'crowded-short': -0.1,
  defensive: 0.06,
};

/**
 * Pure deterministic standard-normal-like draw using Irwin-Hall(12) centered at 0
 * (exact mean 0, variance 1, finite bounded support with zero log(0) singularities).
 */
function nextStandardNormal(
  rng: RngState,
): { readonly value: number; readonly nextRng: RngState } {
  let current = rng;
  let sum = 0;
  for (let i = 0; i < 12; i += 1) {
    const d = nextFloat(current);
    sum += d.value;
    current = d.next;
  }
  return { value: sum - 6, nextRng: current };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function roundToTenth(value: number): number {
  return normalizeZero(Math.round(value * 10) / 10);
}

/**
 * Deterministically generates `INITIAL_HISTORY_PRIOR_WEEKS` (7) prior weekly prices
 * ending strictly at each company's Week-1 `initialPricePence` (8 points total),
 * shaped by a shared weekly market factor coherent with `initialRegime`,
 * using a derived local Mulberry32 sub-seed so the main gameplay RNG stream is untouched.
 */
export function generateInitialPriceHistory(
  seed: string | number,
  pack: ScenarioPack,
  initialPricesPence: Readonly<Record<string, number>>,
  initialRegime: MarketRegime = 'chop',
): Record<string, readonly number[]> {
  let historyRng = createRng(`${String(seed)}::pre-week-1-history`);
  const profile = getRegimeProfile(initialRegime);

  // Pre-draw shared weekly market factors for the 7 prior steps (index 0 = oldest, 6 = Week 0 -> Week 1)
  const weeklyMarketFactorsPct = new Array<number>(INITIAL_HISTORY_PRIOR_WEEKS);
  for (let step = 0; step < INITIAL_HISTORY_PRIOR_WEEKS; step += 1) {
    const zDraw = nextStandardNormal(historyRng);
    historyRng = zDraw.nextRng;
    const z = clamp(zDraw.value, -2.2, 2.2);

    if (step === INITIAL_HISTORY_PRIOR_WEEKS - 1) {
      // Final pre-Week-1 step reflects the active opening regime so the Week-1 tape matches the banner
      if (initialRegime === 'riskOff') {
        weeklyMarketFactorsPct[step] =
          profile.marketDriftPct * 1.4 - Math.abs(z) * (profile.marketVolPct * 0.55);
      } else if (initialRegime === 'grindUp') {
        weeklyMarketFactorsPct[step] =
          profile.marketDriftPct * 1.6 + Math.abs(z) * (profile.marketVolPct * 0.55);
      } else if (initialRegime === 'squeezeMania') {
        weeklyMarketFactorsPct[step] =
          profile.marketDriftPct * 1.4 + Math.abs(z) * (profile.marketVolPct * 0.45);
      } else {
        weeklyMarketFactorsPct[step] = z * (profile.marketVolPct * 0.65);
      }
    } else {
      weeklyMarketFactorsPct[step] =
        profile.marketDriftPct + z * (profile.marketVolPct * 0.75);
    }
  }

  const priceHistoryPence: Record<string, readonly number[]> = {};

  for (const company of pack.companies) {
    const initialPrice = initialPricesPence[company.ticker];
    if (initialPrice === undefined) {
      continue;
    }

    const maxPricePence = Math.max(
      MIN_PRICE_PENCE * 10,
      initialPrice * MAX_PRICE_MULTIPLIER,
    );
    const volPct = Math.max(0, company.weeklyVolatilityPct);
    const moveCapPct = Math.min(22, Math.max(10, volPct * 2.2));
    const baseDrift = ARCHETYPE_WEEKLY_DRIFT_PCT[company.archetype];

    const series = new Array<number>(INITIAL_HISTORY_PRIOR_WEEKS + 1);
    let curr = initialPrice;
    series[INITIAL_HISTORY_PRIOR_WEEKS] = curr;

    for (let i = INITIAL_HISTORY_PRIOR_WEEKS - 1; i >= 0; i -= 1) {
      if (volPct === 0 && company.beta === 0) {
        series[i] = curr;
        continue;
      }

      const zDraw = nextStandardNormal(historyRng);
      historyRng = zDraw.nextRng;
      const z = clamp(zDraw.value, -2.5, 2.5);

      const isFinalStep = i === INITIAL_HISTORY_PRIOR_WEEKS - 1;
      const idioScale = isFinalStep ? 0.5 : 0.75;
      const squeezeBiasPct =
        isFinalStep &&
        initialRegime === 'squeezeMania' &&
        (company.archetype === 'crowded-short' || company.squeezeRisk === 'high')
          ? 2.2
          : 0;

      const rawReturnPct =
        baseDrift +
        company.beta * weeklyMarketFactorsPct[i]! +
        z * (volPct * idioScale) +
        squeezeBiasPct;
      const rPct = clamp(rawReturnPct, -moveCapPct, moveCapPct);
      const r = rPct / 100;
      const prev = clamp(
        roundPence(curr / (1 + r)),
        MIN_PRICE_PENCE,
        maxPricePence,
      );
      series[i] = prev;
      curr = prev;
    }

    priceHistoryPence[company.ticker] = series;
  }

  return priceHistoryPence;
}

/**
 * Determines the staggered ex-dividend payout cadence:
 * - 13 weeks (quarterly) for runs >= 26 weeks
 * - 4 weeks for shorter 10–25 week scenario drills
 */
export function getDividendCadenceWeeks(pack: ScenarioPack): number {
  return pack.rules.totalWeeks >= 26 ? 13 : 4;
}

function getFirstExDivWeek(
  divPayerIndex: number,
  divPayerCount: number,
  cadenceWeeks: number,
): number {
  if (cadenceWeeks <= 1) {
    return 1;
  }
  // Start at Week 2 or later so Week 1 gives players visibility before the first ex-div date.
  const offset = Math.floor(
    (divPayerIndex * (cadenceWeeks - 1)) / Math.max(1, divPayerCount),
  );
  return Math.min(cadenceWeeks, 2 + offset);
}

/**
 * Computes staggered periodic ex-dividend payouts (per share, integer pence)
 * settling on `week`. Returns an empty record when `enableDividends` is false.
 */
export function getDividendsForWeek(
  pack: ScenarioPack,
  week: number,
): Readonly<Record<string, number>> {
  const payouts: Record<string, number> = {};
  if (!pack.mechanics.enableDividends || week < 1 || week > pack.rules.totalWeeks) {
    return payouts;
  }

  const cadence = getDividendCadenceWeeks(pack);
  const payers = pack.companies.filter((c) => c.weeklyDividend > 0);
  const payerCount = payers.length;

  payers.forEach((company, idx) => {
    const firstWeek = getFirstExDivWeek(idx, payerCount, cadence);
    if (week >= firstWeek && (week - firstWeek) % cadence === 0) {
      payouts[company.ticker] = majorToPence(company.weeklyDividend * cadence);
    }
  });

  return payouts;
}

/**
 * Exposes per-ticker ex-dividend preview flags (`exDivNextWeek` & `upcomingDividendPence`)
 * for the player's current turn (`currentWeek`) so UI badges reflect upcoming ex-div obligations.
 */
export function getDividendScheduleSnapshot(
  pack: ScenarioPack,
  currentWeek: number,
): Readonly<Record<string, TickerDividendInfo>> {
  const cadence = getDividendCadenceWeeks(pack);
  const result: Record<string, TickerDividendInfo> = {};

  if (!pack.mechanics.enableDividends) {
    for (const company of pack.companies) {
      result[company.ticker] = {
        exDivNextWeek: false,
        upcomingDividendPence: 0,
        nextExDivWeek: null,
        cadenceWeeks: cadence,
      };
    }
    return result;
  }

  const payers = pack.companies.filter((c) => c.weeklyDividend > 0);
  const payerIndexByTicker = new Map<string, number>();
  payers.forEach((c, i) => payerIndexByTicker.set(c.ticker, i));

  for (const company of pack.companies) {
    const payerIdx = payerIndexByTicker.get(company.ticker);
    if (payerIdx === undefined) {
      result[company.ticker] = {
        exDivNextWeek: false,
        upcomingDividendPence: 0,
        nextExDivWeek: null,
        cadenceWeeks: cadence,
      };
      continue;
    }

    const firstWeek = getFirstExDivWeek(payerIdx, payers.length, cadence);
    let nextWeek: number | null = null;
    if (currentWeek <= pack.rules.totalWeeks) {
      if (currentWeek <= firstWeek) {
        nextWeek = firstWeek;
      } else {
        const cyclesElapsed = Math.ceil((currentWeek - firstWeek) / cadence);
        const candidate = firstWeek + cyclesElapsed * cadence;
        nextWeek = candidate <= pack.rules.totalWeeks ? candidate : null;
      }
    }

    const exDivNextWeek = nextWeek === currentWeek;
    const payoutPence = majorToPence(company.weeklyDividend * cadence);

    result[company.ticker] = {
      exDivNextWeek,
      upcomingDividendPence: exDivNextWeek ? payoutPence : 0,
      nextExDivWeek: nextWeek,
      cadenceWeeks: cadence,
    };
  }

  return result;
}

function computeTargetBorrowRateAprPct(
  company: CompanyDefinition,
  regime: MarketRegime,
  hasPendingSqueeze: boolean,
): number {
  const profile = getRegimeProfile(regime);
  let target = company.baseBorrowRatePct;

  if (company.squeezeRisk === 'none') {
    return target;
  }

  const riskScale =
    company.squeezeRisk === 'high'
      ? 1.0
      : company.squeezeRisk === 'medium'
        ? 0.55
        : 0.2;

  target += profile.borrowPressureAprPct * riskScale;

  if (company.archetype === 'crowded-short' && regime === 'squeezeMania') {
    target += 8;
  }

  if (hasPendingSqueeze) {
    target += company.squeezeRisk === 'high' ? 18 : 12;
  }

  return clamp(target, MIN_BORROW_APR_PCT, MAX_BORROW_APR_PCT);
}

/**
 * Generates one weekly market tick:
 * - Resolves catalysts scheduled for `week`
 * - Advances per-stock prices using regime factor * beta + idiosyncratic noise + catalyst shock
 * - Enforces strict price floors and runaway compounding caps
 * - Evolves per-stock borrow rates (spiking during squeezeMania / telegraphed squeezes, mean-reverting otherwise)
 */
export function generateMarketTick(
  rng: RngState,
  pack: ScenarioPack,
  week: number,
  regime: MarketRegime,
  currentPricesPence: Readonly<Record<string, number>>,
  currentBorrowRatesAprPct: Readonly<Record<string, number>>,
  pendingCatalysts: readonly PendingCatalyst[],
): { readonly tick: MarketTickResult; readonly nextRng: RngState } {
  let currentRng = rng;
  const profile = getRegimeProfile(regime);

  // 1. Resolve catalysts firing this week
  const catalystRes = resolveCatalystsForWeek(currentRng, week, pendingCatalysts);
  currentRng = catalystRes.nextRng;

  const resolvedByTicker = new Map<
    string,
    { shockPct: number; borrowSpikePct: number }
  >();
  for (const r of catalystRes.resolved) {
    const existing = resolvedByTicker.get(r.ticker);
    if (existing) {
      existing.shockPct += r.shockPct;
      existing.borrowSpikePct += r.borrowSpikePct;
    } else {
      resolvedByTicker.set(r.ticker, {
        shockPct: r.shockPct,
        borrowSpikePct: r.borrowSpikePct,
      });
    }
  }

  const pendingSqueezeTickers = new Set<string>(
    catalystRes.remaining.filter((p) => p.isSqueeze).map((p) => p.ticker),
  );

  // 2. Shared weekly market factor draw
  const marketZDraw = nextStandardNormal(currentRng);
  currentRng = marketZDraw.nextRng;
  const marketZ = clamp(marketZDraw.value, -3.0, 3.0);

  let tailShockPct = 0;
  if (profile.downsideTailProb > 0) {
    const tailRoll = nextFloat(currentRng);
    currentRng = tailRoll.next;
    if (tailRoll.value < profile.downsideTailProb) {
      const tailDraw = nextRange(
        currentRng,
        profile.downsideTailRangePct[0],
        profile.downsideTailRangePct[1],
      );
      currentRng = tailDraw.next;
      tailShockPct = tailDraw.value;
    }
  }

  const marketFactorPct =
    profile.marketDriftPct + marketZ * profile.marketVolPct + tailShockPct;

  // 3. Per-company price & borrow evolution
  const nextPricesPence: Record<string, number> = {};
  const nextBorrowRatesAprPct: Record<string, number> = {};
  const movesByTicker: Record<string, TickerMoveDetail> = {};

  for (const company of pack.companies) {
    const prevPrice =
      currentPricesPence[company.ticker] ?? majorToPence(company.initialPrice);
    const initialPricePence = majorToPence(company.initialPrice);
    const maxPricePence = Math.max(
      MIN_PRICE_PENCE * 10,
      initialPricePence * MAX_PRICE_MULTIPLIER,
    );

    const idioZDraw = nextStandardNormal(currentRng);
    currentRng = idioZDraw.nextRng;
    const idioZ = clamp(idioZDraw.value, -2.8, 2.8);

    const baseDrift = ARCHETYPE_WEEKLY_DRIFT_PCT[company.archetype];
    let noiseReturnPct =
      baseDrift +
      company.beta * marketFactorPct +
      idioZ * (company.weeklyVolatilityPct * profile.idiosyncraticVolMult);

    // Gentle valuation gravity to prevent unrealistic runaway compounding
    const priceRatio = prevPrice / Math.max(1, initialPricePence);
    if (priceRatio > 3.0 && noiseReturnPct > 0) {
      noiseReturnPct = noiseReturnPct * 0.55 - 0.25;
    } else if (priceRatio < 0.28 && noiseReturnPct < 0) {
      noiseReturnPct = noiseReturnPct * 0.55;
    }

    const noiseCap = Math.min(26, Math.max(12, company.weeklyVolatilityPct * 2.4));
    noiseReturnPct = clamp(noiseReturnPct, -noiseCap, noiseCap);

    const catalystHit = resolvedByTicker.get(company.ticker);
    const shockPct = catalystHit
      ? clamp(catalystHit.shockPct, -85, 140)
      : 0;

    const afterNoise = prevPrice * (1 + noiseReturnPct / 100);
    const afterCatalyst = afterNoise * (1 + shockPct / 100);
    const newPrice = clamp(
      roundPence(afterCatalyst),
      MIN_PRICE_PENCE,
      maxPricePence,
    );

    nextPricesPence[company.ticker] = newPrice;

    // Borrow rate evolution
    const prevBorrow =
      currentBorrowRatesAprPct[company.ticker] ?? company.baseBorrowRatePct;
    let newBorrow = prevBorrow;

    if (pack.mechanics.enableBorrowFees) {
      const hasPendingSqueeze = pendingSqueezeTickers.has(company.ticker);
      const targetBorrow = computeTargetBorrowRateAprPct(
        company,
        regime,
        hasPendingSqueeze,
      );

      const noiseDraw = nextRange(currentRng, -0.4, 0.4);
      currentRng = noiseDraw.next;

      const revertSpeed = hasPendingSqueeze ? 0.55 : 0.35;
      let evolved =
        prevBorrow + revertSpeed * (targetBorrow - prevBorrow) + noiseDraw.value;

      if (catalystHit && catalystHit.borrowSpikePct > 0) {
        evolved += catalystHit.borrowSpikePct;
      }

      if (company.squeezeRisk === 'none') {
        evolved = clamp(
          evolved,
          Math.max(MIN_BORROW_APR_PCT, company.baseBorrowRatePct - 0.5),
          company.baseBorrowRatePct + 1.5,
        );
      } else {
        evolved = clamp(evolved, MIN_BORROW_APR_PCT, MAX_BORROW_APR_PCT);
      }

      newBorrow = roundToTenth(evolved);
    }

    nextBorrowRatesAprPct[company.ticker] = newBorrow;

    const actualReturnPct =
      prevPrice > 0
        ? roundPct2(((newPrice - prevPrice) / prevPrice) * 100)
        : 0;

    movesByTicker[company.ticker] = {
      ticker: company.ticker,
      previousPricePence: prevPrice,
      newPricePence: newPrice,
      returnPct: actualReturnPct,
      previousBorrowRateAprPct: prevBorrow,
      newBorrowRateAprPct: newBorrow,
    };
  }

  return {
    tick: {
      pricesPence: nextPricesPence,
      borrowRatesAprPct: nextBorrowRatesAprPct,
      marketFactorPct: roundPct2(marketFactorPct),
      movesByTicker,
      resolvedCatalysts: catalystRes.resolved,
      remainingPendingCatalysts: catalystRes.remaining,
    },
    nextRng: currentRng,
  };
}
