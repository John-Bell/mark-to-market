import { describe, expect, it } from 'vitest';
import { createFixturePackInput } from '../__tests__/fixtures';
import { parseScenarioPack } from './scenarioPack';

describe('ScenarioPack schema validation', () => {
  it('parses a valid ScenarioPack and applies default mechanics fields', () => {
    const input = createFixturePackInput();
    // Strip optional defaulted mechanics to confirm defaults apply
    const {
      commissionBps: _c,
      marginInterestAprPct: _m,
      liquidationSlippagePct: _s,
      liquidationTargetBufferPct: _b,
      ...baseMechanics
    } = input.mechanics;

    const result = parseScenarioPack({
      ...input,
      mechanics: baseMechanics,
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.schemaVersion).toBe(1);
      expect(result.data.mechanics.commissionBps).toBe(10);
      expect(result.data.mechanics.marginInterestAprPct).toBe(8);
      expect(result.data.mechanics.liquidationSlippagePct).toBe(4);
      expect(result.data.mechanics.liquidationTargetBufferPct).toBe(5);
    }
  });

  it('rejects unsupported schemaVersion', () => {
    const result = parseScenarioPack({
      ...createFixturePackInput(),
      schemaVersion: 2,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors.some((e) => e.path === 'schemaVersion')).toBe(true);
    }
  });

  it('rejects regimeWeights that do not sum to ~1.0', () => {
    const result = parseScenarioPack(
      createFixturePackInput({
        marketModel: {
          regimeWeights: {
            grindUp: 0.5,
            chop: 0.3,
            riskOff: 0.3,
            squeezeMania: 0.1,
          },
        },
      }),
    );

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(
        result.errors.some((e) => e.path.includes('marketModel.regimeWeights')),
      ).toBe(true);
    }
  });

  it('rejects maintenanceMarginPct >= initialMarginPct', () => {
    const equalResult = parseScenarioPack(
      createFixturePackInput({
        rules: {
          totalWeeks: 26,
          startingCash: 100_000,
          currencySymbol: '£',
          initialMarginPct: 30,
          maintenanceMarginPct: 30,
          quarterlyHurdlePct: 3,
          redemptionPctOnMiss: 15,
          shutdownFloorPct: 20,
        },
      }),
    );
    expect(equalResult.ok).toBe(false);
    if (!equalResult.ok) {
      expect(
        equalResult.errors.some((e) => e.path === 'rules.maintenanceMarginPct'),
      ).toBe(true);
    }

    const greaterResult = parseScenarioPack(
      createFixturePackInput({
        rules: {
          totalWeeks: 26,
          startingCash: 100_000,
          currencySymbol: '£',
          initialMarginPct: 30,
          maintenanceMarginPct: 40,
          quarterlyHurdlePct: 3,
          redemptionPctOnMiss: 15,
          shutdownFloorPct: 20,
        },
      }),
    );
    expect(greaterResult.ok).toBe(false);
  });

  it('rejects invalid maxLeverage (< 1 or conflicting with maintenanceMarginPct)', () => {
    const tooLow = parseScenarioPack(
      createFixturePackInput({
        mechanics: {
          allowShorting: false,
          maxLeverage: 0.5,
          enableBorrowFees: false,
          enableDividends: false,
          enableSqueezes: false,
          enableRedemptions: false,
        },
      }),
    );
    expect(tooLow.ok).toBe(false);

    // maxLeverage 5x implies 20% equity/GMV, which is below maintenanceMarginPct 25%
    const conflictsWithMm = parseScenarioPack(
      createFixturePackInput({
        mechanics: {
          allowShorting: true,
          maxLeverage: 5.0,
          enableBorrowFees: true,
          enableDividends: true,
          enableSqueezes: true,
          enableRedemptions: true,
        },
      }),
    );
    expect(conflictsWithMm.ok).toBe(false);
    if (!conflictsWithMm.ok) {
      expect(
        conflictsWithMm.errors.some((e) => e.path === 'mechanics.maxLeverage'),
      ).toBe(true);
    }
  });

  it('rejects negative or zero initialPrice and negative startingCash', () => {
    const base = createFixturePackInput();
    const firstCompany = base.companies[0]!;

    const badPrice = parseScenarioPack({
      ...base,
      companies: [{ ...firstCompany, initialPrice: -10 }],
    });
    expect(badPrice.ok).toBe(false);
    if (!badPrice.ok) {
      expect(
        badPrice.errors.some((e) => e.path === 'companies.0.initialPrice'),
      ).toBe(true);
    }

    const badCash = parseScenarioPack({
      ...base,
      rules: { ...base.rules, startingCash: 0 },
    });
    expect(badCash.ok).toBe(false);
  });

  it('rejects missing or duplicate company IDs and tickers', () => {
    const base = createFixturePackInput();
    const firstCompany = base.companies[0]!;

    const emptyCompanies = parseScenarioPack({
      ...base,
      companies: [],
    });
    expect(emptyCompanies.ok).toBe(false);

    const missingId = parseScenarioPack({
      ...base,
      companies: [{ ...firstCompany, id: '   ' }],
    });
    expect(missingId.ok).toBe(false);
    if (!missingId.ok) {
      expect(missingId.errors.some((e) => e.path === 'companies.0.id')).toBe(
        true,
      );
    }

    const duplicateId = parseScenarioPack({
      ...base,
      companies: [
        firstCompany,
        { ...firstCompany, ticker: 'DIFF' },
      ],
    });
    expect(duplicateId.ok).toBe(false);
    if (!duplicateId.ok) {
      expect(duplicateId.errors.some((e) => e.path === 'companies.1.id')).toBe(
        true,
      );
    }

    const duplicateTicker = parseScenarioPack({
      ...base,
      companies: [
        firstCompany,
        { ...firstCompany, id: 'other-id', ticker: firstCompany.ticker.toLowerCase() },
      ],
    });
    expect(duplicateTicker.ok).toBe(false);
  });

  it('rejects bad shock ranges (min > max or price shock <= -100%)', () => {
    const base = createFixturePackInput();
    const firstCat = base.catalystPool[0]!;

    const invertedRange = parseScenarioPack({
      ...base,
      catalystPool: [{ ...firstCat, priceShockRangePct: [10, -10] }],
    });
    expect(invertedRange.ok).toBe(false);

    const wipeoutRange = parseScenarioPack({
      ...base,
      catalystPool: [{ ...firstCat, priceShockRangePct: [-100, -50] }],
    });
    expect(wipeoutRange.ok).toBe(false);

    const invertedBorrowRange = parseScenarioPack({
      ...base,
      catalystPool: [{ ...firstCat, borrowSpikeRangePct: [30, 10] }],
    });
    expect(invertedBorrowRange.ok).toBe(false);
  });

  it('rejects guaranteedCatalysts referencing unknown catalystId or out-of-bounds windowWeeks', () => {
    const base = createFixturePackInput();

    const missingCatalyst = parseScenarioPack({
      ...base,
      guaranteedCatalysts: [{ catalystId: 'non-existent', windowWeeks: [1, 5] }],
    });
    expect(missingCatalyst.ok).toBe(false);

    const outOfBounds = parseScenarioPack({
      ...base,
      guaranteedCatalysts: [
        { catalystId: 'cat-sec-probe', windowWeeks: [1, base.rules.totalWeeks + 1] },
      ],
    });
    expect(outOfBounds.ok).toBe(false);

    const invertedWindow = parseScenarioPack({
      ...base,
      guaranteedCatalysts: [{ catalystId: 'cat-sec-probe', windowWeeks: [8, 3] }],
    });
    expect(invertedWindow.ok).toBe(false);
  });

  it('accepts optional targetSectors and rejects empty or blank sector entries', () => {
    const base = createFixturePackInput();
    const firstCat = base.catalystPool[0]!;

    const validTargeted = parseScenarioPack({
      ...base,
      catalystPool: [
        { ...firstCat, targetSectors: ['  Technology  ', 'Software'] },
        ...base.catalystPool.slice(1),
      ],
    });
    expect(validTargeted.ok).toBe(true);
    if (validTargeted.ok) {
      expect(validTargeted.data.catalystPool[0]?.targetSectors).toEqual([
        'Technology',
        'Software',
      ]);
      expect(validTargeted.data.catalystPool[1]?.targetSectors).toBeUndefined();
    }

    const emptyArray = parseScenarioPack({
      ...base,
      catalystPool: [
        { ...firstCat, targetSectors: [] },
        ...base.catalystPool.slice(1),
      ],
    });
    expect(emptyArray.ok).toBe(false);
    if (!emptyArray.ok) {
      expect(
        emptyArray.errors.some(
          (e) => e.path === 'catalystPool.0.targetSectors',
        ),
      ).toBe(true);
    }

    const blankSector = parseScenarioPack({
      ...base,
      catalystPool: [
        { ...firstCat, targetSectors: ['Technology', '   '] },
        ...base.catalystPool.slice(1),
      ],
    });
    expect(blankSector.ok).toBe(false);
    if (!blankSector.ok) {
      expect(
        blankSector.errors.some(
          (e) => e.path === 'catalystPool.0.targetSectors.1',
        ),
      ).toBe(true);
    }
  });
});
