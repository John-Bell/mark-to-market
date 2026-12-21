import { describe, expect, it } from 'vitest';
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
});
