import { describe, expect, it } from 'vitest';
import {
  assertAccountingInvariants,
  createFixturePack,
} from '../__tests__/fixtures';
import { createRng, nextInt, pickOne } from '../rng';
import {
  applyRedemption,
  cashDebitPence,
  checkAndLiquidate,
  createInitialPortfolio,
  equityPence,
  estimateWeeklyCarry,
  executeTrade,
  gmvPence,
  grossLeverage,
  initialMarginRequiredPence,
  lmvPence,
  maintenanceMarginRequiredPence,
  marginCushionPct,
  previewTrade,
  roundPence,
  settleWeeklyCarry,
  singleStockLiquidationPrice,
  smvPence,
  type PortfolioState,
} from './index';

describe('Single-Ledger Prime Brokerage Accounting Engine', () => {
  describe('Zero-position edge cases', () => {
    it('handles an empty book cleanly with no division by zero or NaN', () => {
      const pack = createFixturePack();
      const portfolio = createInitialPortfolio(pack);

      expect(portfolio.cashPence).toBe(10_000_000); // £100,000
      expect(lmvPence(portfolio)).toBe(0);
      expect(smvPence(portfolio)).toBe(0);
      expect(gmvPence(portfolio)).toBe(0);
      expect(equityPence(portfolio)).toBe(10_000_000);
      expect(cashDebitPence(portfolio)).toBe(0);
      expect(initialMarginRequiredPence(portfolio, pack)).toBe(0);
      expect(maintenanceMarginRequiredPence(portfolio, pack)).toBe(0);
      expect(marginCushionPct(portfolio, pack)).toBeNull();
      expect(grossLeverage(portfolio)).toBe(0);
      expect(singleStockLiquidationPrice(portfolio, pack, 'HYPE')).toBeNull();

      const carry = estimateWeeklyCarry(portfolio, pack);
      expect(carry.marginInterestPence).toBe(0);
      expect(carry.borrowFeesPence).toBe(0);
      expect(carry.totalCarryCostPence).toBe(0);

      assertAccountingInvariants(portfolio, pack);
    });
  });

  describe('Short-sale proceeds and margin discipline', () => {
    it('credits short proceeds to cash without creating equity or allowing unconstrained spending', () => {
      const pack = createFixturePack({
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
        },
      });
      const initial = createInitialPortfolio(pack);

      // Short 1,000 shares of HYPE @ £100 = £100,000 notional (10,000,000p)
      // Commission = 10 bps = £100 (10,000p)
      const shortRes = executeTrade(initial, pack, {
        ticker: 'HYPE',
        deltaShares: -1000,
      });
      expect(shortRes.ok).toBe(true);
      if (!shortRes.ok) return;

      const s1 = shortRes.state;
      expect(s1.cashPence).toBe(19_990_000); // £100k start + £100k proceeds - £100 comm
      expect(smvPence(s1)).toBe(10_000_000);
      expect(equityPence(s1)).toBe(9_990_000); // Equity fell by exact commission, NOT increased
      expect(cashDebitPence(s1)).toBe(0); // cash >= smv
      assertAccountingInvariants(s1, pack);

      // Player has £199,900 cash on paper, but CANNOT spend £150,000 buying longs
      // because total GMV (£250,000) would exceed 2x leverage / 50% IM on £99,900 equity!
      const overSpend = executeTrade(s1, pack, {
        ticker: 'COW',
        deltaShares: 3000, // 3000 * £50 = £150,000
      });
      expect(overSpend.ok).toBe(false);
      if (!overSpend.ok) {
        expect(['INSUFFICIENT_MARGIN', 'LEVERAGE_EXCEEDED']).toContain(
          overSpend.code,
        );
      }

      // Buying £90,000 of COW brings GMV to £190,000 <= 2 * ~£99,810 -> allowed!
      const validLong = executeTrade(s1, pack, {
        ticker: 'COW',
        deltaShares: 1800, // £90,000
      });
      expect(validLong.ok).toBe(true);
      if (!validLong.ok) return;
      assertAccountingInvariants(validLong.state, pack);
      // Cash = 19,990,000 - 9,000,000 - 9,000 = 10,981,000 >= SMV 10,000,000 -> debit = 0
      expect(cashDebitPence(validLong.state)).toBe(0);
    });

    it('tracks cashDebit accurately when longs exceed unencumbered cash', () => {
      const pack = createFixturePack({
        mechanics: {
          allowShorting: true,
          maxLeverage: 2.0,
          enableBorrowFees: true,
          enableDividends: true,
          enableSqueezes: true,
          enableRedemptions: true,
          commissionBps: 0,
          marginInterestAprPct: 8,
          liquidationSlippagePct: 4,
          liquidationTargetBufferPct: 5,
        },
      });
      const initial = createInitialPortfolio(pack);

      // Buy £150,000 of HYPE (1,500 shares @ £100) on £100,000 cash -> £50,000 margin debit
      const buyRes = executeTrade(initial, pack, {
        ticker: 'HYPE',
        deltaShares: 1500,
      });
      expect(buyRes.ok).toBe(true);
      if (!buyRes.ok) return;

      expect(buyRes.state.cashPence).toBe(-5_000_000);
      expect(cashDebitPence(buyRes.state)).toBe(5_000_000);
      expect(equityPence(buyRes.state)).toBe(10_000_000);
      assertAccountingInvariants(buyRes.state, pack);

      // Now also short £40,000 of SQZ (1,000 shares @ £40)
      // Cash becomes -£50k + £40k = -£10k, SMV = £40k -> cashDebit MUST STILL BE £50k!
      const shortRes = executeTrade(buyRes.state, pack, {
        ticker: 'SQZ',
        deltaShares: -1000,
      });
      expect(shortRes.ok).toBe(true);
      if (!shortRes.ok) return;

      expect(shortRes.state.cashPence).toBe(-1_000_000);
      expect(smvPence(shortRes.state)).toBe(4_000_000);
      expect(cashDebitPence(shortRes.state)).toBe(5_000_000);
      assertAccountingInvariants(shortRes.state, pack);
    });
  });

  describe('Trade execution, flip-across-zero, and permissions', () => {
    it('splits a flip-across-zero trade accurately for both long->short and short->long', () => {
      const pack = createFixturePack({
        mechanics: {
          allowShorting: true,
          maxLeverage: 2.0,
          enableBorrowFees: true,
          enableDividends: true,
          enableSqueezes: true,
          enableRedemptions: true,
          commissionBps: 0,
          marginInterestAprPct: 8,
          liquidationSlippagePct: 4,
          liquidationTargetBufferPct: 5,
        },
      });
      const initial = createInitialPortfolio(pack);

      // Buy 100 HYPE @ £100 (10,000p)
      const r1 = executeTrade(initial, pack, { ticker: 'HYPE', deltaShares: 100 });
      expect(r1.ok).toBe(true);
      if (!r1.ok) return;

      // Price rallies to £120 (12,000p); sell 150 (flip +100 -> -50)
      const moved: PortfolioState = {
        ...r1.state,
        pricesPence: { ...r1.state.pricesPence, HYPE: 12_000 },
      };

      const flipToShort = executeTrade(moved, pack, {
        ticker: 'HYPE',
        deltaShares: -150,
      });
      expect(flipToShort.ok).toBe(true);
      if (!flipToShort.ok) return;

      expect(flipToShort.fill.flippedAcrossZero).toBe(true);
      // Realized P&L on closing +100 from £100 to £120 = +£2,000 (+200,000p)
      expect(flipToShort.fill.realizedPnlDeltaPence).toBe(200_000);
      expect(flipToShort.state.positions['HYPE']).toEqual({
        shares: -50,
        avgEntryPricePence: 12_000,
        realizedPnlPence: 0,
      });
      assertAccountingInvariants(flipToShort.state, pack);

      // Now price drops to £90 (9,000p); buy 120 (flip -50 -> +70)
      const movedDown: PortfolioState = {
        ...flipToShort.state,
        pricesPence: { ...flipToShort.state.pricesPence, HYPE: 9_000 },
      };
      const flipToLong = executeTrade(movedDown, pack, {
        ticker: 'HYPE',
        deltaShares: 120,
      });
      expect(flipToLong.ok).toBe(true);
      if (!flipToLong.ok) return;

      expect(flipToLong.fill.flippedAcrossZero).toBe(true);
      // Realized P&L on covering -50 from £120 to £90 = +£1,500 (+150,000p)
      expect(flipToLong.fill.realizedPnlDeltaPence).toBe(150_000);
      expect(flipToLong.state.positions['HYPE']).toEqual({
        shares: 70,
        avgEntryPricePence: 9_000,
        realizedPnlPence: 0,
      });
      assertAccountingInvariants(flipToLong.state, pack);
    });

    it('blocks risk-increasing trades past leverage cap while permitting risk-reducing covers/closes', () => {
      const pack = createFixturePack({
        mechanics: {
          allowShorting: true,
          maxLeverage: 1.5, // stricter than 50% IM (100/1.5 = 66.67% equity required)
          enableBorrowFees: true,
          enableDividends: true,
          enableSqueezes: true,
          enableRedemptions: true,
          commissionBps: 0,
          marginInterestAprPct: 8,
          liquidationSlippagePct: 4,
          liquidationTargetBufferPct: 5,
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
        },
      });
      const initial = createInitialPortfolio(pack);

      // Trying to open £160,000 (1.6x > 1.5x maxLeverage) must be rejected
      const tooLevered = executeTrade(initial, pack, {
        ticker: 'HYPE',
        deltaShares: -1600,
      });
      expect(tooLevered.ok).toBe(false);
      if (!tooLevered.ok) {
        expect(tooLevered.code).toBe('LEVERAGE_EXCEEDED');
      }

      // Open £140,000 short (1.4x <= 1.5x)
      const opened = executeTrade(initial, pack, {
        ticker: 'HYPE',
        deltaShares: -1400,
      });
      expect(opened.ok).toBe(true);
      if (!opened.ok) return;

      // Price moves against short to £130 -> equity drops to £100k - £42k = £58k, GMV = £182k (~3.14x > 1.5x)
      const stressed: PortfolioState = {
        ...opened.state,
        pricesPence: { ...opened.state.pricesPence, HYPE: 13_000 },
      };

      // Adding even 1 more short share must be blocked
      const addShort = executeTrade(stressed, pack, {
        ticker: 'HYPE',
        deltaShares: -1,
      });
      expect(addShort.ok).toBe(false);

      // Risk-reducing cover (buying back 200 shares) MUST be permitted even while over-levered!
      const partialCover = executeTrade(stressed, pack, {
        ticker: 'HYPE',
        deltaShares: 200,
      });
      expect(partialCover.ok).toBe(true);
      if (!partialCover.ok) return;
      expect(partialCover.state.positions['HYPE']?.shares).toBe(-1200);
      assertAccountingInvariants(partialCover.state, pack);

      // Full cover to zero removes the position cleanly
      const fullCover = executeTrade(partialCover.state, pack, {
        ticker: 'HYPE',
        deltaShares: 1200,
      });
      expect(fullCover.ok).toBe(true);
      if (!fullCover.ok) return;
      expect(fullCover.state.positions['HYPE']).toBeUndefined();
      assertAccountingInvariants(fullCover.state, pack);
    });

    it('rejects shorting when allowShorting is false', () => {
      const pack = createFixturePack({
        mechanics: {
          allowShorting: false,
          maxLeverage: 1.0,
          enableBorrowFees: false,
          enableDividends: true,
          enableSqueezes: false,
          enableRedemptions: false,
        },
      });
      const initial = createInitialPortfolio(pack);

      const attempt = executeTrade(initial, pack, {
        ticker: 'HYPE',
        deltaShares: -10,
      });
      expect(attempt.ok).toBe(false);
      if (!attempt.ok) {
        expect(attempt.code).toBe('SHORTING_DISABLED');
      }

      // Also reject flipping a long position into a short
      const longRes = executeTrade(initial, pack, {
        ticker: 'HYPE',
        deltaShares: 100,
      });
      expect(longRes.ok).toBe(true);
      if (!longRes.ok) return;

      const flipAttempt = executeTrade(longRes.state, pack, {
        ticker: 'HYPE',
        deltaShares: -150,
      });
      expect(flipAttempt.ok).toBe(false);
      if (!flipAttempt.ok) {
        expect(flipAttempt.code).toBe('SHORTING_DISABLED');
      }
    });

    it('accepts exact maxLeverage (1.15x / 2.3x) at-limit trades despite binary float inaccuracy while rejecting +1 share', () => {
      for (const maxLeverage of [1.15, 2.3]) {
        for (const startingCash of [1_000, 100_000]) {
          const sharePriceMajor = startingCash === 1_000 ? 1 : 100;
          const exactShares = Math.round(
            (startingCash * maxLeverage) / sharePriceMajor,
          );

          const pack = createFixturePack({
            mechanics: {
              allowShorting: true,
              maxLeverage,
              enableBorrowFees: false,
              enableDividends: false,
              enableSqueezes: false,
              enableRedemptions: false,
              commissionBps: 0,
              marginInterestAprPct: 0,
              liquidationSlippagePct: 4,
              liquidationTargetBufferPct: 5,
            },
            rules: {
              totalWeeks: 26,
              startingCash,
              currencySymbol: '£',
              initialMarginPct: 40,
              maintenanceMarginPct: 25,
              quarterlyHurdlePct: 3,
              redemptionPctOnMiss: 15,
              shutdownFloorPct: 20,
            },
            companies: [
              {
                id: 'exact-co',
                ticker: 'EXCT',
                name: 'Exact Limit Corp',
                sector: 'Industrials',
                archetype: 'cyclical',
                initialPrice: sharePriceMajor,
                weeklyDividend: 0,
                weeklyVolatilityPct: 1,
                beta: 1,
                baseBorrowRatePct: 1,
                squeezeRisk: 'none',
                summary: 'Exact leverage cap boundary test stock.',
              },
            ],
            catalystPool: [],
            guaranteedCatalysts: [],
          });

          const initial = createInitialPortfolio(pack);

          const atLimit = executeTrade(initial, pack, {
            ticker: 'EXCT',
            deltaShares: exactShares,
          });
          expect(atLimit.ok).toBe(true);
          if (atLimit.ok) {
            assertAccountingInvariants(atLimit.state, pack);
          }

          const overByOne = executeTrade(initial, pack, {
            ticker: 'EXCT',
            deltaShares: exactShares + 1,
          });
          expect(overByOne.ok).toBe(false);
          if (!overByOne.ok) {
            expect(overByOne.code).toBe('LEVERAGE_EXCEEDED');
          }
        }
      }
    });

    it('formats margin and leverage rejection reasons using the pack currencySymbol in major units instead of minor-unit p', () => {
      const usdImPack = createFixturePack({
        mechanics: {
          allowShorting: true,
          maxLeverage: 3.0,
          enableBorrowFees: false,
          enableDividends: false,
          enableSqueezes: false,
          enableRedemptions: false,
          commissionBps: 0,
          marginInterestAprPct: 0,
          liquidationSlippagePct: 4,
          liquidationTargetBufferPct: 5,
        },
        rules: {
          totalWeeks: 26,
          startingCash: 100_000,
          currencySymbol: '$',
          initialMarginPct: 50,
          maintenanceMarginPct: 25,
          quarterlyHurdlePct: 3,
          redemptionPctOnMiss: 15,
          shutdownFloorPct: 20,
        },
      });
      const usdInitial = createInitialPortfolio(usdImPack);

      // Exceeds 50% initialMarginPct ($250k GMV requires $125k IM vs $100k equity)
      const imRejected = executeTrade(usdInitial, usdImPack, {
        ticker: 'HYPE',
        deltaShares: 2500,
      });
      expect(imRejected.ok).toBe(false);
      if (!imRejected.ok) {
        expect(imRejected.code).toBe('INSUFFICIENT_MARGIN');
        expect(imRejected.reason).toContain('$100000.00');
        expect(imRejected.reason).toContain('$125000.00');
        expect(imRejected.reason).not.toMatch(/\d+p\b/);
      }

      // Exceeds maxLeverage (1.5x) while passing 50% initialMarginPct ($160k GMV -> $80k IM <= $100k equity)
      const usdLevPack = createFixturePack({
        ...usdImPack,
        mechanics: {
          ...usdImPack.mechanics,
          maxLeverage: 1.5,
        },
      });
      const levRejected = executeTrade(
        createInitialPortfolio(usdLevPack),
        usdLevPack,
        {
          ticker: 'HYPE',
          deltaShares: 1600,
        },
      );
      expect(levRejected.ok).toBe(false);
      if (!levRejected.ok) {
        expect(levRejected.code).toBe('LEVERAGE_EXCEEDED');
        expect(levRejected.reason).toContain('$160000.00');
        expect(levRejected.reason).toContain('$100000.00');
        expect(levRejected.reason).not.toMatch(/\d+p\b/);
      }
    });

    it('provides accurate before/after What-If trade previews without mutating state', () => {
      const pack = createFixturePack();
      const initial = createInitialPortfolio(pack);

      const preview = previewTrade(initial, pack, {
        ticker: 'HYPE',
        deltaShares: -1000,
      });

      expect(preview.ok).toBe(true);
      if (!preview.ok) return;

      expect(preview.before.gmvPence).toBe(0);
      expect(preview.before.marginCushionPct).toBeNull();
      expect(preview.before.singleStockLiquidationPricePence).toBeNull();

      expect(preview.after.gmvPence).toBe(10_000_000);
      expect(preview.after.marginCushionPct).not.toBeNull();
      expect(preview.after.weeklyCarryPence).toBeGreaterThan(0);
      expect(preview.after.singleStockLiquidationPricePence).toBeGreaterThan(10_000);

      // Original state remains untouched
      expect(initial.positions).toEqual({});
      expect(initial.cashPence).toBe(10_000_000);
    });
  });

  describe('Single-stock liquidation price exactness', () => {
    it('computes exact break-even maintenance margin price for shorts and levered longs', () => {
      const pack = createFixturePack({
        mechanics: {
          allowShorting: true,
          maxLeverage: 2.0,
          enableBorrowFees: true,
          enableDividends: true,
          enableSqueezes: true,
          enableRedemptions: true,
          commissionBps: 0,
          marginInterestAprPct: 8,
          liquidationSlippagePct: 4,
          liquidationTargetBufferPct: 5,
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
        },
      });
      const initial = createInitialPortfolio(pack);

      // Short 1,000 HYPE @ £100 -> cash = £200k, E_other = £200k, m = 0.25
      // Break-even: 200,000 / (1.25 * 1,000) = £160.00 (16,000p)
      const shortRes = executeTrade(initial, pack, {
        ticker: 'HYPE',
        deltaShares: -1000,
      });
      expect(shortRes.ok).toBe(true);
      if (!shortRes.ok) return;

      const shortLiq = singleStockLiquidationPrice(shortRes.state, pack, 'HYPE');
      expect(shortLiq).toBe(16_000);

      // At 16,000p: right on MM; at 16,001p: breaches MM!
      const atLiq: PortfolioState = {
        ...shortRes.state,
        pricesPence: { ...shortRes.state.pricesPence, HYPE: 16_000 },
      };
      expect(equityPence(atLiq)).toBe(maintenanceMarginRequiredPence(atLiq, pack));

      const aboveLiq: PortfolioState = {
        ...shortRes.state,
        pricesPence: { ...shortRes.state.pricesPence, HYPE: 16_001 },
      };
      expect(equityPence(aboveLiq)).toBeLessThan(
        maintenanceMarginRequiredPence(aboveLiq, pack),
      );

      // Levered long: buy 2,000 HYPE @ £100 -> cash = -£100k, m = 0.25
      // Break-even: 100,000 / (0.75 * 2,000) = £66.6667 -> 6,667p
      const longRes = executeTrade(initial, pack, {
        ticker: 'HYPE',
        deltaShares: 2000,
      });
      expect(longRes.ok).toBe(true);
      if (!longRes.ok) return;

      const longLiq = singleStockLiquidationPrice(longRes.state, pack, 'HYPE');
      expect(longLiq).toBe(6_667);

      const belowLongLiq: PortfolioState = {
        ...longRes.state,
        pricesPence: { ...longRes.state.pricesPence, HYPE: 6_666 },
      };
      expect(equityPence(belowLongLiq)).toBeLessThan(
        maintenanceMarginRequiredPence(belowLongLiq, pack),
      );

      // Unlevered long: buy 500 HYPE @ £100 -> cash = £50k -> unreachable (null)
      const unlevered = executeTrade(initial, pack, {
        ticker: 'HYPE',
        deltaShares: 500,
      });
      expect(unlevered.ok).toBe(true);
      if (!unlevered.ok) return;
      expect(singleStockLiquidationPrice(unlevered.state, pack, 'HYPE')).toBeNull();
    });
  });

  describe('Weekly carry and dividends', () => {
    it('settles long dividends, short dividend outflows, borrow fees, and margin interest accurately', () => {
      const pack = createFixturePack({
        mechanics: {
          allowShorting: true,
          maxLeverage: 2.0,
          enableBorrowFees: true,
          enableDividends: true,
          enableSqueezes: true,
          enableRedemptions: true,
          commissionBps: 0,
          marginInterestAprPct: 8,
          liquidationSlippagePct: 4,
          liquidationTargetBufferPct: 5,
        },
      });
      let state = createInitialPortfolio(pack);

      // Long 2,400 COW @ £50 = £120,000 (cash becomes -£20,000, debit = £20,000)
      const r1 = executeTrade(state, pack, { ticker: 'COW', deltaShares: 2400 });
      expect(r1.ok).toBe(true);
      if (!r1.ok) return;
      state = r1.state;

      // Short 1,000 SQZ @ £40 = £40,000 (35% APR borrow)
      // Cash becomes +£20,000, SMV = £40,000 -> cashDebit = max(0, 40k - 20k) = £20,000
      const r2 = executeTrade(state, pack, { ticker: 'SQZ', deltaShares: -1000 });
      expect(r2.ok).toBe(true);
      if (!r2.ok) return;
      state = r2.state;

      expect(cashDebitPence(state)).toBe(2_000_000);

      const expectedMarginInterest = roundPence((2_000_000 * 0.08) / 52);
      const expectedBorrowFee = roundPence((4_000_000 * 0.35) / 52);

      // COW pays 25p/share dividend (+60,000p received); SQZ pays 10p/share (-10,000p paid by short)
      const settlement = settleWeeklyCarry(state, pack, { COW: 25, SQZ: 10 });

      expect(settlement.marginInterestPence).toBe(expectedMarginInterest);
      expect(settlement.borrowFeesPence).toBe(expectedBorrowFee);
      expect(settlement.dividendsReceivedPence).toBe(60_000);
      expect(settlement.dividendsPaidPence).toBe(10_000);
      expect(settlement.netCashDeltaPence).toBe(
        60_000 - 10_000 - expectedMarginInterest - expectedBorrowFee,
      );
      expect(settlement.state.cashPence).toBe(
        state.cashPence + settlement.netCashDeltaPence,
      );
      assertAccountingInvariants(settlement.state, pack);
    });

    it('suppresses borrow fees and dividends when disabled in pack mechanics', () => {
      const pack = createFixturePack({
        mechanics: {
          allowShorting: true,
          maxLeverage: 2.0,
          enableBorrowFees: false,
          enableDividends: false,
          enableSqueezes: false,
          enableRedemptions: false,
          commissionBps: 0,
          marginInterestAprPct: 8,
          liquidationSlippagePct: 4,
          liquidationTargetBufferPct: 5,
        },
      });
      const initial = createInitialPortfolio(pack);
      const r1 = executeTrade(initial, pack, { ticker: 'SQZ', deltaShares: -1000 });
      expect(r1.ok).toBe(true);
      if (!r1.ok) return;

      const settlement = settleWeeklyCarry(r1.state, pack, { SQZ: 50 });
      expect(settlement.borrowFeesPence).toBe(0);
      expect(settlement.dividendsPaidPence).toBe(0);
      expect(settlement.dividendsReceivedPence).toBe(0);
      expect(settlement.marginInterestPence).toBe(0); // cashDebit is 0
      expect(settlement.state.cashPence).toBe(r1.state.cashPence);
    });
  });

  describe('Forced liquidation and redemptions', () => {
    it('partially covers minimum shares with slippage penalty to restore MM + buffer', () => {
      const pack = createFixturePack({
        mechanics: {
          allowShorting: true,
          maxLeverage: 2.0,
          enableBorrowFees: true,
          enableDividends: true,
          enableSqueezes: true,
          enableRedemptions: true,
          commissionBps: 0,
          marginInterestAprPct: 8,
          liquidationSlippagePct: 4,
          liquidationTargetBufferPct: 5,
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
        },
      });
      const initial = createInitialPortfolio(pack);
      const shortRes = executeTrade(initial, pack, {
        ticker: 'HYPE',
        deltaShares: -1000,
      });
      expect(shortRes.ok).toBe(true);
      if (!shortRes.ok) return;

      // Price spikes to £165 -> SMV = £165k, equity = £35k < MM (£41.25k)
      // Target = (25% + 5%) = 30% of GMV
      const breached: PortfolioState = {
        ...shortRes.state,
        pricesPence: { ...shortRes.state.pricesPence, HYPE: 16_500 },
      };

      const liq = checkAndLiquidate(breached, pack);
      expect(liq.status).toBe('liquidated');
      expect(liq.autopsy).toHaveLength(1);

      const record = liq.autopsy[0]!;
      expect(record.ticker).toBe('HYPE');
      expect(record.side).toBe('short');
      expect(record.sharesClosed).toBe(338); // Exact minimum shares to restore 30% target
      expect(record.marketPricePence).toBe(16_500);
      expect(record.fillPricePence).toBe(17_160); // 16,500 * 1.04
      expect(record.slippageCostPence).toBe(338 * 660);

      // Slippage penalty equals exact equity drop
      expect(liq.initialEquityPence - liq.finalEquityPence).toBe(
        liq.totalSlippageCostPence,
      );

      // Partial trim: 662 shares remain open, equity >= 30% of remaining GMV
      expect(liq.state.positions['HYPE']?.shares).toBe(-662);
      const remainingGmv = gmvPence(liq.state);
      expect(liq.finalEquityPence).toBeGreaterThanOrEqual(
        roundPence(0.3 * remainingGmv),
      );
      assertAccountingInvariants(liq.state, pack);
    });

    it('enforces exact liquidation priority: worst short loss -> borrow tie-breaker -> largest long gross', () => {
      const pack = createFixturePack({
        mechanics: {
          allowShorting: true,
          maxLeverage: 3.0,
          enableBorrowFees: true,
          enableDividends: true,
          enableSqueezes: true,
          enableRedemptions: true,
          commissionBps: 0,
          marginInterestAprPct: 8,
          liquidationSlippagePct: 4,
          liquidationTargetBufferPct: 5,
        },
        rules: {
          totalWeeks: 26,
          startingCash: 100_000,
          currencySymbol: '£',
          initialMarginPct: 35,
          maintenanceMarginPct: 25,
          quarterlyHurdlePct: 3,
          redemptionPctOnMiss: 15,
          shutdownFloorPct: 20,
        },
      });

      // Construct a state directly with:
      // - Short SQZ: -500 @ avg £40, now £60 -> loss £10,000, borrow 35%
      // - Short HYPE: -500 @ avg £100, now £120 -> SAME loss £10,000, borrow 18%
      // - Long DEF: +1,000 @ £80 -> gross £80,000
      // - Long COW: +800 @ £50 -> gross £40,000
      // Total LMV = £120k, SMV = £90k, GMV = £210k, MM = £52.5k, Target (30%) = £63k.
      // Pick cash so equity = £22k (< MM, requires liquidating both shorts AND partially into largest long DEF).
      // equity = cash + 120k - 90k = 22k => cash = -8k (-800,000p)
      const state: PortfolioState = {
        cashPence: -800_000,
        positions: {
          HYPE: { shares: -500, avgEntryPricePence: 10_000, realizedPnlPence: 0 },
          SQZ: { shares: -500, avgEntryPricePence: 4_000, realizedPnlPence: 0 },
          COW: { shares: 800, avgEntryPricePence: 5_000, realizedPnlPence: 0 },
          DEF: { shares: 1000, avgEntryPricePence: 8_000, realizedPnlPence: 0 },
        },
        pricesPence: {
          HYPE: 12_000,
          SQZ: 6_000,
          COW: 5_000,
          DEF: 8_000,
        },
        borrowRatesAprPct: {
          HYPE: 18,
          SQZ: 35,
          COW: 2,
          DEF: 1.5,
        },
      };

      const liq = checkAndLiquidate(state, pack);
      expect(liq.status).toBe('liquidated');
      // Expected order:
      // 1) SQZ (tied worst short loss £10k, higher borrow 35% > 18%)
      // 2) HYPE (second short, loss £10k, borrow 18%)
      // 3) DEF (largest long gross £80k > COW £40k)
      expect(liq.autopsy.map((r) => r.ticker)).toEqual(['SQZ', 'HYPE', 'DEF']);
      expect(liq.state.positions['SQZ']).toBeUndefined();
      expect(liq.state.positions['HYPE']).toBeUndefined();
      expect(liq.state.positions['COW']?.shares).toBe(800); // Untouched
      assertAccountingInvariants(liq.state, pack);
    });

    it('returns insolvent immediately on a gap move wiping out equity', () => {
      const pack = createFixturePack();
      const initial = createInitialPortfolio(pack);
      const shortRes = executeTrade(initial, pack, {
        ticker: 'HYPE',
        deltaShares: -1000,
      });
      expect(shortRes.ok).toBe(true);
      if (!shortRes.ok) return;

      // Massive gap squeeze to £220 -> equity = -£20,100 <= 0
      const gapped: PortfolioState = {
        ...shortRes.state,
        pricesPence: { ...shortRes.state.pricesPence, HYPE: 22_000 },
      };

      const liq = checkAndLiquidate(gapped, pack);
      expect(liq.status).toBe('insolvent');
      expect(liq.autopsy).toEqual([]);
      expect(liq.finalEquityPence).toBeLessThanOrEqual(0);
    });

    it('deducts redemption cash directly, raising cashDebit and triggering forced liquidation', () => {
      const pack = createFixturePack({
        mechanics: {
          allowShorting: true,
          maxLeverage: 2.0,
          enableBorrowFees: true,
          enableDividends: true,
          enableSqueezes: true,
          enableRedemptions: true,
          commissionBps: 0,
          marginInterestAprPct: 8,
          liquidationSlippagePct: 4,
          liquidationTargetBufferPct: 5,
        },
      });
      const initial = createInitialPortfolio(pack);

      // Buy £190,000 of HYPE (1,900 shares @ £100) -> cash = -£90k, equity = £100k
      const bought = executeTrade(initial, pack, {
        ticker: 'HYPE',
        deltaShares: 1900,
      });
      expect(bought.ok).toBe(true);
      if (!bought.ok) return;

      // Price drops to £72 -> LMV = £136,800, equity = £46,800, MM (25%) = £34,200 (still OK)
      const stressed: PortfolioState = {
        ...bought.state,
        pricesPence: { ...bought.state.pricesPence, HYPE: 7_200 },
      };
      expect(checkAndLiquidate(stressed, pack).status).toBe('ok');

      const debitBefore = cashDebitPence(stressed);
      // 30% investor redemption -> £14,040 deducted directly from cash
      // Equity drops to £32,760 < MM (£34,200) -> triggers forced liquidation!
      const red = applyRedemption(stressed, pack, 30);
      expect(red.applied).toBe(true);
      expect(red.redemptionPence).toBe(roundPence(4_680_000 * 0.3));
      expect(cashDebitPence(red.state)).toBe(debitBefore + red.redemptionPence);
      assertAccountingInvariants(red.state, pack);

      const liq = checkAndLiquidate(red.state, pack);
      expect(liq.status).toBe('liquidated');
      expect(liq.autopsy.length).toBeGreaterThan(0);
      assertAccountingInvariants(liq.state, pack);
    });

    it('does not deduct cash when enableRedemptions is false', () => {
      const pack = createFixturePack({
        mechanics: {
          allowShorting: false,
          maxLeverage: 1.0,
          enableBorrowFees: false,
          enableDividends: false,
          enableSqueezes: false,
          enableRedemptions: false,
        },
      });
      const initial = createInitialPortfolio(pack);
      const red = applyRedemption(initial, pack, 20);
      expect(red.applied).toBe(false);
      expect(red.redemptionPence).toBe(0);
      expect(red.state.cashPence).toBe(initial.cashPence);
    });
  });

  describe('Randomized fuzz / invariant suite (200 sequences)', () => {
    it('preserves every prime-brokerage invariant across 200 seeded trade/carry/price/liquidation sequences', () => {
      const pack = createFixturePack({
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
        rules: {
          totalWeeks: 26,
          startingCash: 100_000,
          currencySymbol: '£',
          initialMarginPct: 45,
          maintenanceMarginPct: 25,
          quarterlyHurdlePct: 3,
          redemptionPctOnMiss: 15,
          shutdownFloorPct: 20,
        },
      });

      const tickers = pack.companies.map((c) => c.ticker);
      let rng = createRng('phase1-fuzz-200');

      for (let seq = 0; seq < 200; seq += 1) {
        let state = createInitialPortfolio(pack);
        assertAccountingInvariants(state, pack);

        for (let step = 0; step < 12; step += 1) {
          // 1. Attempt 1-2 random trades
          for (let t = 0; t < 2; t += 1) {
            const pickT = pickOne(rng, tickers);
            rng = pickT.next;
            const qtyDraw = nextInt(rng, -400, 400);
            rng = qtyDraw.next;

            const equityBefore = equityPence(state);
            const res = executeTrade(state, pack, {
              ticker: pickT.value,
              deltaShares: qtyDraw.value,
            });

            if (res.ok) {
              // Executing a trade only changes equity by -commissionPence
              expect(equityPence(res.state)).toBe(
                equityBefore - res.fill.commissionPence,
              );
              state = res.state;
              assertAccountingInvariants(state, pack);
            }
          }

          // 2. Random weekly price shock (-25% to +35%)
          const nextPrices: Record<string, number> = { ...state.pricesPence };
          for (const ticker of tickers) {
            const shockDraw = nextInt(rng, -25, 35);
            rng = shockDraw.next;
            const oldPrice = nextPrices[ticker]!;
            nextPrices[ticker] = Math.max(
              100,
              roundPence(oldPrice * (1 + shockDraw.value / 100)),
            );
          }
          state = { ...state, pricesPence: nextPrices };
          assertAccountingInvariants(state, pack);

          // 3. Weekly carry & dividend settlement
          const settled = settleWeeklyCarry(state, pack, {
            COW: 25,
            DEF: 10,
          });
          state = settled.state;
          assertAccountingInvariants(state, pack);

          // 4. Occasional investor redemption
          const redRoll = nextInt(rng, 1, 10);
          rng = redRoll.next;
          if (redRoll.value === 1) {
            const red = applyRedemption(state, pack, 15);
            state = red.state;
            assertAccountingInvariants(state, pack);
          }

          // 5. Maintenance margin & forced liquidation check
          const liq = checkAndLiquidate(state, pack);
          state = liq.state;
          assertAccountingInvariants(state, pack);

          if (liq.status === 'insolvent') {
            expect(equityPence(state)).toBeLessThanOrEqual(0);
            break;
          }

          if (liq.status === 'liquidated') {
            expect(liq.initialEquityPence - liq.finalEquityPence).toBe(
              liq.totalSlippageCostPence,
            );
            expect(equityPence(state)).toBeGreaterThanOrEqual(
              maintenanceMarginRequiredPence(state, pack),
            );
          }
        }
      }
    });
  });
});
