import { normalizeZero, roundPct2 } from '../accounting/money';
import { nextFloat, nextInt, nextRange, pickOne, type RngState } from '../rng';
import type {
  CatalystTemplate,
  CompanyDefinition,
  MarketRegime,
  ScenarioPack,
  SqueezeRisk,
} from '../schema/scenarioPack';
import { getRegimeProfile } from './regimes';
import type {
  PendingCatalyst,
  ResolvedCatalyst,
  ScheduledGuaranteedCatalyst,
} from './types';

const SQUEEZE_RISK_WEIGHT: Readonly<Record<SqueezeRisk, number>> = {
  none: 0,
  low: 1,
  medium: 3,
  high: 6,
};

/**
 * Identifies whether a catalyst template represents a short squeeze event.
 * Uses the explicit `isSqueeze` flag when present, or infers from crowded-short
 * templates with positive upside shock.
 */
export function isSqueezeCatalyst(catalyst: CatalystTemplate): boolean {
  if (catalyst.isSqueeze !== undefined) {
    return catalyst.isSqueeze;
  }
  return (
    catalyst.targetArchetype === 'crowded-short' &&
    catalyst.priceShockRangePct[1] > 0
  );
}

export function getEligibleCompaniesForCatalyst(
  pack: ScenarioPack,
  catalyst: CatalystTemplate,
): CompanyDefinition[] {
  const squeeze = isSqueezeCatalyst(catalyst);
  const allowedSectors =
    catalyst.targetSectors && catalyst.targetSectors.length > 0
      ? new Set(
          catalyst.targetSectors.map((sector) => sector.trim().toLowerCase()),
        )
      : null;

  return pack.companies.filter((company) => {
    if (company.archetype !== catalyst.targetArchetype) {
      return false;
    }
    if (
      allowedSectors !== null &&
      !allowedSectors.has(company.sector.trim().toLowerCase())
    ) {
      return false;
    }
    // Fairness rule: stocks with squeezeRisk === 'none' never receive squeeze catalysts.
    if (squeeze && company.squeezeRisk === 'none') {
      return false;
    }
    return true;
  });
}

function pickWeightedCompany(
  rng: RngState,
  companies: readonly CompanyDefinition[],
  squeeze: boolean,
): { readonly company: CompanyDefinition; readonly nextRng: RngState } {
  if (!squeeze) {
    const picked = pickOne(rng, companies);
    return { company: picked.value, nextRng: picked.next };
  }

  const weights = companies.map((c) => SQUEEZE_RISK_WEIGHT[c.squeezeRisk]);
  const total = weights.reduce((acc, w) => acc + w, 0);
  if (total <= 0) {
    const picked = pickOne(rng, companies);
    return { company: picked.value, nextRng: picked.next };
  }

  const draw = nextFloat(rng);
  let cursor = draw.value * total;
  for (let i = 0; i < companies.length; i += 1) {
    cursor -= weights[i]!;
    if (cursor <= 0 && weights[i]! > 0) {
      return { company: companies[i]!, nextRng: draw.next };
    }
  }
  return { company: companies[companies.length - 1]!, nextRng: draw.next };
}

/**
 * Schedules any `guaranteedCatalysts` inside their `[minWeek, maxWeek]` window
 * using the seeded PRNG, avoiding same-ticker same-week collisions.
 */
export function scheduleGuaranteedCatalysts(
  rng: RngState,
  pack: ScenarioPack,
): {
  readonly scheduled: readonly ScheduledGuaranteedCatalyst[];
  readonly nextRng: RngState;
} {
  const guaranteed = pack.guaranteedCatalysts ?? [];
  if (guaranteed.length === 0) {
    return { scheduled: [], nextRng: rng };
  }

  const catalystById = new Map<string, CatalystTemplate>();
  for (const c of pack.catalystPool) {
    catalystById.set(c.id, c);
  }

  let currentRng = rng;
  const scheduled: ScheduledGuaranteedCatalyst[] = [];
  const occupied = new Set<string>();

  for (const item of guaranteed) {
    const template = catalystById.get(item.catalystId);
    if (!template) {
      continue;
    }

    const squeeze = isSqueezeCatalyst(template);
    if (squeeze && !pack.mechanics.enableSqueezes) {
      continue;
    }

    const eligible = getEligibleCompaniesForCatalyst(pack, template);
    if (eligible.length === 0) {
      continue;
    }

    const [rawMin, rawMax] = item.windowWeeks;
    const minWeek = Math.max(1, rawMin);
    const maxWeek = Math.min(pack.rules.totalWeeks, rawMax);
    if (minWeek > maxWeek) {
      continue;
    }

    // Prefer a fireWeek that leaves room for full telegraphing inside the window.
    const preferredMin =
      minWeek <= template.telegraphWeeks && maxWeek > template.telegraphWeeks
        ? Math.min(maxWeek, template.telegraphWeeks + 1)
        : minWeek;

    const candidatePairs: Array<{ company: CompanyDefinition; fireWeek: number }> =
      [];
    for (const company of eligible) {
      for (let w = preferredMin; w <= maxWeek; w += 1) {
        if (!occupied.has(`${company.ticker}:${w}`)) {
          candidatePairs.push({ company, fireWeek: w });
        }
      }
    }

    let chosenCompany: CompanyDefinition;
    let chosenWeek: number;

    if (candidatePairs.length > 0) {
      const picked = pickOne(currentRng, candidatePairs);
      currentRng = picked.next;
      chosenCompany = picked.value.company;
      chosenWeek = picked.value.fireWeek;
    } else {
      const compDraw = pickWeightedCompany(currentRng, eligible, squeeze);
      currentRng = compDraw.nextRng;
      const weekDraw = nextInt(currentRng, preferredMin, maxWeek);
      currentRng = weekDraw.next;
      chosenCompany = compDraw.company;
      chosenWeek = weekDraw.value;
    }

    occupied.add(`${chosenCompany.ticker}:${chosenWeek}`);
    scheduled.push({
      catalystId: template.id,
      fireWeek: chosenWeek,
      companyId: chosenCompany.id,
      ticker: chosenCompany.ticker,
    });
  }

  return { scheduled, nextRng: currentRng };
}

function getOrganicTriggerProbability(regime: MarketRegime): number {
  switch (regime) {
    case 'squeezeMania':
      return 0.48;
    case 'riskOff':
      return 0.44;
    case 'chop':
      return 0.36;
    case 'grindUp':
      return 0.34;
  }
}

function getCatalystTemplateWeight(
  template: CatalystTemplate,
  regime: MarketRegime,
): number {
  const profile = getRegimeProfile(regime);
  const squeeze = isSqueezeCatalyst(template);
  if (squeeze) {
    return profile.squeezeWeightMult;
  }

  const avgShock =
    (template.priceShockRangePct[0] + template.priceShockRangePct[1]) / 2;
  if (regime === 'riskOff' && avgShock < 0) {
    return 1.4;
  }
  if (regime === 'grindUp' && avgShock > 0) {
    return 1.25;
  }
  return 1.0;
}

/**
 * Telegraphs any guaranteed catalysts whose telegraph lead time has been reached,
 * plus optionally draws organic weekly catalysts from `pack.catalystPool`.
 *
 * `upcomingWeek` is the 1-indexed week the player is about to trade in.
 */
export function queueCatalystsForUpcomingWeek(
  rng: RngState,
  pack: ScenarioPack,
  upcomingWeek: number,
  regime: MarketRegime,
  scheduledGuaranteed: readonly ScheduledGuaranteedCatalyst[],
  existingPending: readonly PendingCatalyst[],
): {
  readonly pendingCatalysts: readonly PendingCatalyst[];
  readonly newlyTelegraphed: readonly PendingCatalyst[];
  readonly nextRng: RngState;
} {
  if (upcomingWeek > pack.rules.totalWeeks) {
    return {
      pendingCatalysts: existingPending,
      newlyTelegraphed: [],
      nextRng: rng,
    };
  }

  const catalystById = new Map<string, CatalystTemplate>();
  for (const c of pack.catalystPool) {
    catalystById.set(c.id, c);
  }

  const pending: PendingCatalyst[] = [...existingPending];
  const newlyTelegraphed: PendingCatalyst[] = [];
  const occupiedTickerWeek = new Set<string>(
    pending.map((p) => `${p.ticker}:${p.fireWeek}`),
  );
  const existingGuaranteedKeys = new Set<string>(
    pending
      .filter((p) => p.guaranteed)
      .map((p) => `${p.catalystId}:${p.ticker}:${p.fireWeek}`),
  );

  // 1. Telegraph any scheduled guaranteed catalysts entering their telegraph window
  for (const sched of scheduledGuaranteed) {
    const template = catalystById.get(sched.catalystId);
    if (!template) {
      continue;
    }
    const telegraphStartWeek = Math.max(1, sched.fireWeek - template.telegraphWeeks);
    const key = `${sched.catalystId}:${sched.ticker}:${sched.fireWeek}`;

    if (
      upcomingWeek >= telegraphStartWeek &&
      upcomingWeek <= sched.fireWeek &&
      !existingGuaranteedKeys.has(key)
    ) {
      const entry: PendingCatalyst = {
        instanceId: `g-${sched.catalystId}-${sched.ticker}-w${sched.fireWeek}`,
        catalystId: template.id,
        companyId: sched.companyId,
        ticker: sched.ticker,
        headline: template.headline,
        previewReport: template.previewReport,
        whyItMoved: template.whyItMoved,
        telegraphedWeek: upcomingWeek,
        fireWeek: sched.fireWeek,
        isSqueeze: isSqueezeCatalyst(template),
        priceShockRangePct: template.priceShockRangePct,
        borrowSpikeRangePct: template.borrowSpikeRangePct,
        guaranteed: true,
      };
      pending.push(entry);
      newlyTelegraphed.push(entry);
      occupiedTickerWeek.add(`${sched.ticker}:${sched.fireWeek}`);
      existingGuaranteedKeys.add(key);
    }
  }

  // Reserve guaranteed slots so organic draws don't collide with them
  for (const sched of scheduledGuaranteed) {
    occupiedTickerWeek.add(`${sched.ticker}:${sched.fireWeek}`);
  }

  // 2. Organic catalyst roll (only if pool has eligible catalysts)
  let currentRng = rng;
  const triggerProb = getOrganicTriggerProbability(regime);
  const roll = nextFloat(currentRng);
  currentRng = roll.next;

  if (roll.value < triggerProb && pack.catalystPool.length > 0) {
    const eligibleTemplates = pack.catalystPool.filter((template) => {
      const squeeze = isSqueezeCatalyst(template);
      if (squeeze && !pack.mechanics.enableSqueezes) {
        return false;
      }
      // Enforce fair telegraphing: organic catalysts fire at upcomingWeek + max(1, telegraphWeeks)
      const fireWeek = upcomingWeek + Math.max(1, template.telegraphWeeks);
      if (fireWeek > pack.rules.totalWeeks) {
        return false;
      }
      const companies = getEligibleCompaniesForCatalyst(pack, template).filter(
        (c) => !occupiedTickerWeek.has(`${c.ticker}:${fireWeek}`),
      );
      return companies.length > 0;
    });

    if (eligibleTemplates.length > 0) {
      const weights = eligibleTemplates.map((t) =>
        getCatalystTemplateWeight(t, regime),
      );
      const totalWeight = weights.reduce((acc, w) => acc + w, 0);

      if (totalWeight > 0) {
        const pickRoll = nextFloat(currentRng);
        currentRng = pickRoll.next;
        let cursor = pickRoll.value * totalWeight;
        let chosenTemplate = eligibleTemplates[eligibleTemplates.length - 1]!;
        for (let i = 0; i < eligibleTemplates.length; i += 1) {
          cursor -= weights[i]!;
          if (cursor <= 0) {
            chosenTemplate = eligibleTemplates[i]!;
            break;
          }
        }

        const fireWeek =
          upcomingWeek + Math.max(1, chosenTemplate.telegraphWeeks);
        const squeeze = isSqueezeCatalyst(chosenTemplate);
        const availableCompanies = getEligibleCompaniesForCatalyst(
          pack,
          chosenTemplate,
        ).filter((c) => !occupiedTickerWeek.has(`${c.ticker}:${fireWeek}`));

        if (availableCompanies.length > 0) {
          const pickedComp = pickWeightedCompany(
            currentRng,
            availableCompanies,
            squeeze,
          );
          currentRng = pickedComp.nextRng;
          const company = pickedComp.company;

          const entry: PendingCatalyst = {
            instanceId: `o-${chosenTemplate.id}-${company.ticker}-w${fireWeek}`,
            catalystId: chosenTemplate.id,
            companyId: company.id,
            ticker: company.ticker,
            headline: chosenTemplate.headline,
            previewReport: chosenTemplate.previewReport,
            whyItMoved: chosenTemplate.whyItMoved,
            telegraphedWeek: upcomingWeek,
            fireWeek,
            isSqueeze: squeeze,
            priceShockRangePct: chosenTemplate.priceShockRangePct,
            borrowSpikeRangePct: chosenTemplate.borrowSpikeRangePct,
            guaranteed: false,
          };

          pending.push(entry);
          newlyTelegraphed.push(entry);
          occupiedTickerWeek.add(`${company.ticker}:${fireWeek}`);
        }
      }
    }
  }

  return {
    pendingCatalysts: pending,
    newlyTelegraphed,
    nextRng: currentRng,
  };
}

/**
 * Resolves all pending catalysts scheduled to fire on `week`, drawing
 * deterministic shocks from their configured ranges.
 */
export function resolveCatalystsForWeek(
  rng: RngState,
  week: number,
  pendingCatalysts: readonly PendingCatalyst[],
): {
  readonly resolved: readonly ResolvedCatalyst[];
  readonly remaining: readonly PendingCatalyst[];
  readonly nextRng: RngState;
} {
  let currentRng = rng;
  const resolved: ResolvedCatalyst[] = [];
  const remaining: PendingCatalyst[] = [];

  for (const item of pendingCatalysts) {
    if (item.fireWeek !== week) {
      if (item.fireWeek > week) {
        remaining.push(item);
      }
      continue;
    }

    const shockDraw = nextRange(
      currentRng,
      item.priceShockRangePct[0],
      item.priceShockRangePct[1],
    );
    currentRng = shockDraw.next;
    const shockPct = roundPct2(shockDraw.value);

    let borrowSpikePct = 0;
    if (item.borrowSpikeRangePct) {
      const spikeDraw = nextRange(
        currentRng,
        item.borrowSpikeRangePct[0],
        item.borrowSpikeRangePct[1],
      );
      currentRng = spikeDraw.next;
      borrowSpikePct = normalizeZero(Math.round(spikeDraw.value * 10) / 10);
    }

    resolved.push({
      instanceId: item.instanceId,
      catalystId: item.catalystId,
      companyId: item.companyId,
      ticker: item.ticker,
      headline: item.headline,
      whyItMoved: item.whyItMoved,
      week,
      shockPct,
      borrowSpikePct,
      isSqueeze: item.isSqueeze,
      guaranteed: item.guaranteed,
    });
  }

  return { resolved, remaining, nextRng: currentRng };
}
