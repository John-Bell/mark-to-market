import { describe, expect, it } from 'vitest';
import { getEligibleCompaniesForCatalyst } from '../domain/market';
import { parseScenarioPack } from '../domain/schema/scenarioPack';
import { BUNDLED_PACKS, getPackById } from './index';

describe('Bundled UK ScenarioPacks', () => {
  it('contains 5 validated packs across Tiers 1–5 with unique packIds', () => {
    expect(BUNDLED_PACKS).toHaveLength(5);

    const expectedIds = [
      'desk01-going-short',
      'desk02-cost-of-carry',
      'desk03-margin-survival',
      'desk04-full-desk',
      'career-52',
    ];

    expect(BUNDLED_PACKS.map((p) => p.packId)).toEqual(expectedIds);
    expect(BUNDLED_PACKS.map((p) => p.tierNumber)).toEqual([1, 2, 3, 4, 5]);

    for (const pack of BUNDLED_PACKS) {
      const reparsed = parseScenarioPack(pack);
      expect(reparsed.ok).toBe(true);
      expect(getPackById(pack.packId)).toEqual(pack);
      expect(pack.rules.currencySymbol).toBe('£');
      expect(pack.rules.startingCash).toBe(100_000);
    }

    expect(getPackById('does-not-exist')).toBeUndefined();
  });

  it('aligns uiUnlocks, leverage/margin pairs, and mechanics gates cleanly across all 5 tiers', () => {
    for (const pack of BUNDLED_PACKS) {
      // UI unlock gates must align with active mechanics
      expect(pack.uiUnlocks.showBorrowBadges).toBe(pack.mechanics.enableBorrowFees);
      expect(pack.uiUnlocks.showCarryBreakdown).toBe(
        pack.mechanics.enableBorrowFees || pack.mechanics.enableDividends,
      );
      expect(pack.uiUnlocks.showRedemptionTracker).toBe(
        pack.mechanics.enableRedemptions,
      );

      // Consistent IM / maxLeverage relationship (within 1% rounding tolerance)
      const impliedIm = 100 / pack.mechanics.maxLeverage;
      expect(Math.abs(pack.rules.initialMarginPct - impliedIm)).toBeLessThanOrEqual(
        1,
      );
      expect(pack.rules.maintenanceMarginPct).toBeLessThan(
        pack.rules.initialMarginPct,
      );

      if (!pack.mechanics.enableSqueezes) {
        expect(pack.marketModel.regimeWeights.squeezeMania).toBe(0);
      } else {
        expect(pack.marketModel.regimeWeights.squeezeMania).toBeGreaterThan(0);
      }
    }

    // Specific pack counts & structural expectations
    expect(getPackById('desk01-going-short')!.companies).toHaveLength(6);
    expect(getPackById('desk02-cost-of-carry')!.companies).toHaveLength(8);
    expect(getPackById('desk03-margin-survival')!.companies).toHaveLength(8);
    expect(getPackById('desk04-full-desk')!.companies).toHaveLength(10);
    expect(getPackById('career-52')!.companies).toHaveLength(12);
    expect(getPackById('career-52')!.rules.totalWeeks).toBe(52);
  });

  it('keeps MAYF/TVFD sector-archetype alignment clean and guarantees valid target companies for all catalysts', () => {
    const desk01 = getPackById('desk01-going-short')!;
    expect(desk01.companies.find((c) => c.ticker === 'MAYF')?.archetype).toBe(
      'cyclical',
    );
    expect(desk01.companies.find((c) => c.ticker === 'TVFD')?.archetype).toBe(
      'defensive',
    );

    for (const pack of BUNDLED_PACKS) {
      const mayf = pack.companies.find((c) => c.ticker === 'MAYF');
      if (mayf) {
        expect(mayf.archetype).not.toBe('defensive');
      }
      const tvfd = pack.companies.find((c) => c.ticker === 'TVFD');
      if (tvfd) {
        expect(tvfd.archetype).toBe('defensive');
      }

      const catalystById = new Map(pack.catalystPool.map((c) => [c.id, c]));

      // Every catalystPool template must have at least one eligible target company
      for (const template of pack.catalystPool) {
        const eligible = getEligibleCompaniesForCatalyst(pack, template);
        expect(
          eligible.length,
          `${pack.packId} catalyst "${template.id}" has no eligible companies`,
        ).toBeGreaterThan(0);
      }

      // Every guaranteedCatalyst must reference a valid template with at least one eligible target
      for (const gc of pack.guaranteedCatalysts ?? []) {
        const template = catalystById.get(gc.catalystId);
        expect(template).toBeDefined();
        const eligible = getEligibleCompaniesForCatalyst(pack, template!);
        expect(
          eligible.length,
          `${pack.packId} guaranteed catalyst "${gc.catalystId}" has no eligible companies`,
        ).toBeGreaterThan(0);
      }
    }

    // Verify sector-targeted bundled catalysts never match mismatched companies
    const desk01Contract = desk01.catalystPool.find(
      (c) => c.id === 'desk01-cyclical-contract',
    )!;
    expect(
      getEligibleCompaniesForCatalyst(desk01, desk01Contract).map(
        (c) => c.ticker,
      ),
    ).toEqual(['ALBR']);

    const desk02 = getPackById('desk02-cost-of-carry')!;
    const desk02Pharma = desk02.catalystPool.find(
      (c) => c.id === 'desk02-pharma-approval',
    )!;
    expect(
      getEligibleCompaniesForCatalyst(desk02, desk02Pharma).map((c) => c.ticker),
    ).toEqual(['COTS']);

    const desk03 = getPackById('desk03-margin-survival')!;
    const desk03Supply = desk03.catalystPool.find(
      (c) => c.id === 'desk03-supply-shock',
    )!;
    expect(
      getEligibleCompaniesForCatalyst(desk03, desk03Supply).map((c) => c.ticker),
    ).toEqual(['TYNE', 'ALBR']);

    const desk04 = getPackById('desk04-full-desk')!;
    const desk04Licensing = desk04.catalystPool.find(
      (c) => c.id === 'desk04-defensive-licensing',
    )!;
    expect(
      getEligibleCompaniesForCatalyst(desk04, desk04Licensing).map(
        (c) => c.ticker,
      ),
    ).toEqual(['COTS']);

    const career52 = getPackById('career-52')!;
    const c52Trial = career52.catalystPool.find(
      (c) => c.id === 'c52-defensive-trial-win',
    )!;
    const c52Patent = career52.catalystPool.find(
      (c) => c.id === 'c52-defensive-patent-challenge',
    )!;
    const c52Supply = career52.catalystPool.find(
      (c) => c.id === 'c52-supply-delay',
    )!;
    expect(
      getEligibleCompaniesForCatalyst(career52, c52Trial).map((c) => c.ticker),
    ).toEqual(['COTS']);
    expect(
      getEligibleCompaniesForCatalyst(career52, c52Patent).map((c) => c.ticker),
    ).toEqual(['COTS']);
    expect(
      getEligibleCompaniesForCatalyst(career52, c52Supply).map((c) => c.ticker),
    ).toEqual(['ALBR', 'TYNE']);
  });

  it('keeps bundled company summaries free of archetype/borrow spoilers and includes cheap GC hype setups', () => {
    const spoilerPatterns = [
      /\bHTB\b/i,
      /\bzero squeeze risk\b/i,
      /\bcrowded short\b/i,
      /\bviolent borrow spikes?\b/i,
      /\belevated borrow costs?\b/i,
      /\bhefty periodic ex-dividend\b/i,
      /\blow-correlation ballast\b/i,
    ];

    for (const pack of BUNDLED_PACKS) {
      for (const company of pack.companies) {
        for (const pattern of spoilerPatterns) {
          expect(
            pattern.test(company.summary),
            `${pack.packId} ${company.ticker} summary leaks spoiler pattern ${pattern}: "${company.summary}"`,
          ).toBe(false);
        }
      }
    }

    for (const packId of ['desk02-cost-of-carry', 'desk04-full-desk', 'career-52']) {
      const pack = getPackById(packId)!;
      const gcHype = pack.companies.filter(
        (c) => c.archetype === 'overvalued-hype' && c.baseBorrowRatePct <= 5,
      );
      expect(
        gcHype.length,
        `${packId} should include at least one quietly priced GC overvalued-hype company`,
      ).toBeGreaterThanOrEqual(1);
    }
  });

  it('maintains realistic dividend yields, full catalyst coverage in flagship packs, and two-sided binary catalysts', () => {
    for (const pack of BUNDLED_PACKS) {
      for (const company of pack.companies) {
        const annualYieldPct =
          ((company.weeklyDividend * 52) / company.initialPrice) * 100;
        expect(
          annualYieldPct,
          `${pack.packId} ${company.ticker} implied annual yield ${annualYieldPct.toFixed(1)}% exceeds realistic FTSE bounds`,
        ).toBeLessThanOrEqual(10);
      }
    }

    for (const packId of ['desk04-full-desk', 'career-52']) {
      const pack = getPackById(packId)!;

      // Every stock in Desk 4 and Career 52 must be eligible for at least one catalyst
      for (const company of pack.companies) {
        const eligibleTemplates = pack.catalystPool.filter((template) =>
          getEligibleCompaniesForCatalyst(pack, template).some(
            (c) => c.ticker === company.ticker,
          ),
        );
        expect(
          eligibleTemplates.length,
          `${packId} ${company.ticker} has no eligible catalysts`,
        ).toBeGreaterThanOrEqual(1);
      }

      // Must include at least two genuinely two-sided/binary catalysts (straddling 0%)
      const binaryCatalysts = pack.catalystPool.filter(
        (c) => c.priceShockRangePct[0] < 0 && c.priceShockRangePct[1] > 0,
      );
      expect(binaryCatalysts.length).toBeGreaterThanOrEqual(2);

      // Crowded shorts must have at least one bearish payoff catalyst (not pure squeeze traps)
      const crowdedBearish = pack.catalystPool.filter(
        (c) =>
          c.targetArchetype === 'crowded-short' && c.priceShockRangePct[0] < 0,
      );
      expect(crowdedBearish.length).toBeGreaterThanOrEqual(1);
    }
  });
});
