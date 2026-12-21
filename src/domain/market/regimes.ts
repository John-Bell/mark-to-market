import { nextFloat, type RngState } from '../rng';
import {
  MARKET_REGIMES,
  type MarketRegime,
  type ScenarioPack,
} from '../schema/scenarioPack';
import type { RegimeProfile } from './types';

export const REGIME_PROFILES: Readonly<Record<MarketRegime, RegimeProfile>> = {
  grindUp: {
    regime: 'grindUp',
    label: 'Grind Up',
    marketDriftPct: 0.35,
    marketVolPct: 1.4,
    idiosyncraticVolMult: 0.85,
    downsideTailProb: 0,
    downsideTailRangePct: [0, 0],
    squeezeWeightMult: 0.4,
    borrowPressureAprPct: 0,
  },
  chop: {
    regime: 'chop',
    label: 'Choppy Tape',
    marketDriftPct: 0.0,
    marketVolPct: 1.8,
    idiosyncraticVolMult: 1.15,
    downsideTailProb: 0,
    downsideTailRangePct: [0, 0],
    squeezeWeightMult: 0.8,
    borrowPressureAprPct: 2,
  },
  riskOff: {
    regime: 'riskOff',
    label: 'Risk-Off',
    marketDriftPct: -0.9,
    marketVolPct: 2.9,
    idiosyncraticVolMult: 1.25,
    downsideTailProb: 0.14,
    downsideTailRangePct: [-5.5, -2.5],
    squeezeWeightMult: 0.3,
    borrowPressureAprPct: 0,
  },
  squeezeMania: {
    regime: 'squeezeMania',
    label: 'Squeeze Mania',
    marketDriftPct: 0.25,
    marketVolPct: 2.5,
    idiosyncraticVolMult: 1.2,
    downsideTailProb: 0,
    downsideTailRangePct: [0, 0],
    squeezeWeightMult: 3.5,
    borrowPressureAprPct: 22,
  },
};

const DEFAULT_REGIME_STICKINESS = 0.68;
const DEFAULT_MIN_REGIME_DURATION = 2;
const MAX_REGIME_DURATION = 6;

export function getRegimeProfile(regime: MarketRegime): RegimeProfile {
  return REGIME_PROFILES[regime];
}

function getEffectiveWeights(pack: ScenarioPack): Record<MarketRegime, number> {
  const raw = pack.marketModel.regimeWeights;
  const weights: Record<MarketRegime, number> = {
    grindUp: raw.grindUp,
    chop: raw.chop,
    riskOff: raw.riskOff,
    squeezeMania: pack.mechanics.enableSqueezes ? raw.squeezeMania : 0,
  };

  const sum =
    weights.grindUp + weights.chop + weights.riskOff + weights.squeezeMania;
  if (sum <= 0) {
    // Fallback if pack had 100% squeezeMania while squeezes disabled
    return { grindUp: 0.4, chop: 0.4, riskOff: 0.2, squeezeMania: 0 };
  }
  return weights;
}

function drawWeightedRegime(
  rng: RngState,
  weights: Readonly<Record<MarketRegime, number>>,
): { readonly regime: MarketRegime; readonly nextRng: RngState } {
  const total = MARKET_REGIMES.reduce((acc, r) => acc + weights[r], 0);
  const draw = nextFloat(rng);
  let cursor = draw.value * total;

  for (const regime of MARKET_REGIMES) {
    cursor -= weights[regime];
    if (cursor <= 0 && weights[regime] > 0) {
      return { regime, nextRng: draw.next };
    }
  }

  for (let i = MARKET_REGIMES.length - 1; i >= 0; i -= 1) {
    const r = MARKET_REGIMES[i]!;
    if (weights[r] > 0) {
      return { regime: r, nextRng: draw.next };
    }
  }
  return { regime: 'chop', nextRng: draw.next };
}

function drawRegimeDuration(
  rng: RngState,
  regime: MarketRegime,
  pack: ScenarioPack,
): { readonly weeks: number; readonly nextRng: RngState } {
  const minDur = Math.max(
    1,
    pack.marketModel.minRegimeDurationWeeks ?? DEFAULT_MIN_REGIME_DURATION,
  );
  const stickiness = pack.marketModel.regimeStickiness ?? DEFAULT_REGIME_STICKINESS;
  const maxDur =
    regime === 'squeezeMania'
      ? Math.max(minDur, 4)
      : Math.max(minDur, MAX_REGIME_DURATION);

  let duration = minDur;
  let currentRng = rng;
  while (duration < maxDur) {
    const roll = nextFloat(currentRng);
    currentRng = roll.next;
    if (roll.value < stickiness) {
      duration += 1;
    } else {
      break;
    }
  }

  return { weeks: duration, nextRng: currentRng };
}

export interface RegimeTransitionResult {
  readonly regime: MarketRegime;
  readonly regimeWeeksRemaining: number;
  readonly changed: boolean;
  readonly nextRng: RngState;
}

export function pickInitialRegime(
  rng: RngState,
  pack: ScenarioPack,
): RegimeTransitionResult {
  const weights = getEffectiveWeights(pack);
  const picked = drawWeightedRegime(rng, weights);
  const dur = drawRegimeDuration(picked.nextRng, picked.regime, pack);
  return {
    regime: picked.regime,
    regimeWeeksRemaining: dur.weeks,
    changed: true,
    nextRng: dur.nextRng,
  };
}

export function transitionRegime(
  rng: RngState,
  currentRegime: MarketRegime,
  regimeWeeksRemaining: number,
  pack: ScenarioPack,
): RegimeTransitionResult {
  if (regimeWeeksRemaining > 1) {
    return {
      regime: currentRegime,
      regimeWeeksRemaining: regimeWeeksRemaining - 1,
      changed: false,
      nextRng: rng,
    };
  }

  const weights = getEffectiveWeights(pack);
  const picked = drawWeightedRegime(rng, weights);
  const dur = drawRegimeDuration(picked.nextRng, picked.regime, pack);

  return {
    regime: picked.regime,
    regimeWeeksRemaining: dur.weeks,
    changed: picked.regime !== currentRegime,
    nextRng: dur.nextRng,
  };
}
