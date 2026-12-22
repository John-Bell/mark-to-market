import { describe, expect, it } from 'vitest';
import { createFixturePack } from '../__tests__/fixtures';
import { createInitialPortfolio, majorToPence } from '../accounting';
import { createRng } from '../rng';
import {
  MIN_PRICE_PENCE,
  generateInitialPriceHistory,
  generateMarketTick,
  getDividendCadenceWeeks,
  getDividendScheduleSnapshot,
  getDividendsForWeek,
  getEligibleCompaniesForCatalyst,
  pickInitialRegime,
  queueCatalystsForUpcomingWeek,
  scheduleGuaranteedCatalysts,
  transitionRegime,
  type PendingCatalyst,
} from './index';
import { getPackById } from '../../packs';

describe('Procedural Market & Catalyst Engine', () => {
  describe('Regime state machine', () => {
    it('respects regime stickiness and minimum duration bounds', () => {
      const pack = createFixturePack({
        marketModel: {
          regimeWeights: {
            grindUp: 0.35,
            chop: 0.3,
            riskOff: 0.25,
            squeezeMania: 0.1,
          },
          regimeStickiness: 0.7,
          minRegimeDurationWeeks: 2,
        },
      });

      let rng = createRng('regime-stickiness-test');
      let state = pickInitialRegime(rng, pack);
      rng = state.nextRng;

      const runLengths: number[] = [];
      let currentRunLen = 1;

      for (let w = 0; w < 200; w += 1) {
        const prev = state.regime;
        state = transitionRegime(rng, state.regime, state.regimeWeeksRemaining, pack);
        rng = state.nextRng;
        if (state.regime === prev) {
          currentRunLen += 1;
        } else {
          runLengths.push(currentRunLen);
          currentRunLen = 1;
        }
      }

      expect(runLengths.length).toBeGreaterThan(10);
      // Every regime stretch must be at least minRegimeDurationWeeks (2)
      for (const len of runLengths) {
        expect(len).toBeGreaterThanOrEqual(2);
      }
      const avgRunLen =
        runLengths.reduce((acc, l) => acc + l, 0) / runLengths.length;
      expect(avgRunLen).toBeGreaterThanOrEqual(2.5);
      expect(avgRunLen).toBeLessThanOrEqual(8);
    });

    it('never enters squeezeMania when enableSqueezes is false', () => {
      const pack = createFixturePack({
        mechanics: {
          allowShorting: true,
          maxLeverage: 1.5,
          enableBorrowFees: true,
          enableDividends: true,
          enableSqueezes: false,
          enableRedemptions: false,
        },
        marketModel: {
          regimeWeights: {
            grindUp: 0.3,
            chop: 0.3,
            riskOff: 0.2,
            squeezeMania: 0.2,
          },
        },
      });

      let rng = createRng('no-squeeze-regime');
      let state = pickInitialRegime(rng, pack);
      rng = state.nextRng;
      expect(state.regime).not.toBe('squeezeMania');

      for (let i = 0; i < 150; i += 1) {
        state = transitionRegime(rng, state.regime, state.regimeWeeksRemaining, pack);
        rng = state.nextRng;
        expect(state.regime).not.toBe('squeezeMania');
      }
    });
  });

  describe('Telegraphed catalyst queue and fairness rules', () => {
    it('schedules guaranteed catalysts inside their window and telegraphs before firing', () => {
      const desk01 = getPackById('desk01-going-short')!;
      let rng = createRng('desk01-guaranteed');

      const { scheduled, nextRng } = scheduleGuaranteedCatalysts(rng, desk01);
      rng = nextRng;

      expect(scheduled).toHaveLength(1);
      const item = scheduled[0]!;
      expect(item.fireWeek).toBeGreaterThanOrEqual(3);
      expect(item.fireWeek).toBeLessThanOrEqual(6);

      // Step through weeks until fireWeek and confirm it telegraphs first
      let pending: readonly PendingCatalyst[] = [];
      let telegraphedBeforeFire = false;
      let firedOnTargetWeek = false;
      const portfolio = createInitialPortfolio(desk01);
      let prices = portfolio.pricesPence;
      let borrows = portfolio.borrowRatesAprPct;

      for (let week = 1; week <= desk01.rules.totalWeeks; week += 1) {
        const queued = queueCatalystsForUpcomingWeek(
          rng,
          desk01,
          week,
          'chop',
          scheduled,
          pending,
        );
        rng = queued.nextRng;
        pending = queued.pendingCatalysts;

        if (week === item.fireWeek - 1) {
          const match = pending.find(
            (p) => p.catalystId === item.catalystId && p.guaranteed,
          );
          expect(match).toBeDefined();
          expect(match?.previewReport.length).toBeGreaterThan(10);
          telegraphedBeforeFire = true;
        }

        const step = generateMarketTick(
          rng,
          desk01,
          week,
          'chop',
          prices,
          borrows,
          pending,
        );
        rng = step.nextRng;
        prices = step.tick.pricesPence;
        borrows = step.tick.borrowRatesAprPct;
        pending = step.tick.remainingPendingCatalysts;

        if (week === item.fireWeek) {
          const resolved = step.tick.resolvedCatalysts.find(
            (r) => r.catalystId === item.catalystId && r.guaranteed,
          );
          expect(resolved).toBeDefined();
          expect(resolved?.whyItMoved.length).toBeGreaterThan(10);
          expect(resolved?.shockPct).toBeLessThan(0);
          firedOnTargetWeek = true;
        }
      }

      expect(telegraphedBeforeFire).toBe(true);
      expect(firedOnTargetWeek).toBe(true);
    });

    it('never assigns squeeze catalysts to stocks with squeezeRisk: none', () => {
      const career52 = getPackById('career-52')!;
      const noneRiskTickers = new Set(
        career52.companies
          .filter((c) => c.squeezeRisk === 'none')
          .map((c) => c.ticker),
      );
      expect(noneRiskTickers.size).toBeGreaterThan(0);

      let rng = createRng('fairness-squeeze-check');
      let pending: readonly PendingCatalyst[] = [];
      let squeezeCount = 0;

      for (let run = 0; run < 20; run += 1) {
        pending = [];
        for (let week = 1; week <= career52.rules.totalWeeks; week += 1) {
          const queued = queueCatalystsForUpcomingWeek(
            rng,
            career52,
            week,
            'squeezeMania',
            [],
            pending,
          );
          rng = queued.nextRng;
          pending = queued.pendingCatalysts;

          for (const cat of pending) {
            if (cat.isSqueeze) {
              squeezeCount += 1;
              expect(noneRiskTickers.has(cat.ticker)).toBe(false);
            }
          }
        }
      }

      expect(squeezeCount).toBeGreaterThan(20);
    });

    it('restricts sector-targeted catalysts to matching sectors (case-insensitively) in both guaranteed and organic scheduling', () => {
      const pack = createFixturePack({
        companies: [
          {
            id: 'pharma-co',
            ticker: 'PHRM',
            name: 'Cotswold Pharma',
            sector: 'Healthcare',
            archetype: 'defensive',
            initialPrice: 80,
            weeklyDividend: 0.1,
            weeklyVolatilityPct: 3,
            beta: 0.5,
            baseBorrowRatePct: 1.5,
            squeezeRisk: 'none',
            summary: 'Healthcare defensive.',
          },
          {
            id: 'food-co',
            ticker: 'FOOD',
            name: 'Thames Foods',
            sector: 'Consumer Staples',
            archetype: 'defensive',
            initialPrice: 60,
            weeklyDividend: 0.2,
            weeklyVolatilityPct: 3,
            beta: 0.6,
            baseBorrowRatePct: 1.5,
            squeezeRisk: 'none',
            summary: 'Consumer staples defensive.',
          },
        ],
        catalystPool: [
          {
            id: 'pharma-trial',
            targetArchetype: 'defensive',
            targetSectors: ['healthcare'],
            headline: 'Phase III Readout Scheduled',
            previewReport: 'Trial panel publishes readout next week.',
            whyItMoved: 'Primary endpoint beat benchmark.',
            priceShockRangePct: [8, 15],
            isSqueeze: false,
            telegraphWeeks: 1,
          },
          {
            id: 'unmatched-sector',
            targetArchetype: 'defensive',
            targetSectors: ['Telecoms'],
            headline: 'Spectrum Auction Ahead',
            previewReport: 'Ofcom spectrum allocation due next week.',
            whyItMoved: 'Auction pricing came in below estimates.',
            priceShockRangePct: [-10, -5],
            isSqueeze: false,
            telegraphWeeks: 1,
          },
        ],
        guaranteedCatalysts: [
          { catalystId: 'pharma-trial', windowWeeks: [2, 5] },
          { catalystId: 'unmatched-sector', windowWeeks: [2, 5] },
        ],
      });

      expect(
        getEligibleCompaniesForCatalyst(pack, pack.catalystPool[0]!).map(
          (c) => c.ticker,
        ),
      ).toEqual(['PHRM']);
      expect(
        getEligibleCompaniesForCatalyst(pack, pack.catalystPool[1]!),
      ).toEqual([]);

      let rng = createRng('sector-targeting-test');
      const { scheduled, nextRng } = scheduleGuaranteedCatalysts(rng, pack);
      rng = nextRng;

      // Only the matched sector guaranteed catalyst schedules, and only on PHRM
      expect(scheduled).toHaveLength(1);
      expect(scheduled[0]?.catalystId).toBe('pharma-trial');
      expect(scheduled[0]?.ticker).toBe('PHRM');

      let organicHits = 0;
      for (let run = 0; run < 20; run += 1) {
        let pending: readonly PendingCatalyst[] = [];
        for (let week = 1; week <= 10; week += 1) {
          const queued = queueCatalystsForUpcomingWeek(
            rng,
            pack,
            week,
            'chop',
            [],
            pending,
          );
          rng = queued.nextRng;
          pending = queued.pendingCatalysts;
          for (const cat of queued.newlyTelegraphed) {
            organicHits += 1;
            expect(cat.catalystId).toBe('pharma-trial');
            expect(cat.ticker).toBe('PHRM');
          }
        }
      }
      expect(organicHits).toBeGreaterThan(20);
    });

    it('never lands sector-targeted career-52 catalysts on mismatched companies across multi-season draws', () => {
      const career52 = getPackById('career-52')!;
      const sectorByTicker = new Map(
        career52.companies.map((c) => [c.ticker, c.sector.toLowerCase()]),
      );
      const templateById = new Map(
        career52.catalystPool.map((t) => [t.id, t]),
      );

      let rng = createRng('career52-sector-fidelity');
      let sectorTargetedHits = 0;

      for (let run = 0; run < 15; run += 1) {
        let pending: readonly PendingCatalyst[] = [];
        for (let week = 1; week <= career52.rules.totalWeeks; week += 1) {
          const queued = queueCatalystsForUpcomingWeek(
            rng,
            career52,
            week,
            'chop',
            [],
            pending,
          );
          rng = queued.nextRng;
          pending = queued.pendingCatalysts;

          for (const cat of queued.newlyTelegraphed) {
            const template = templateById.get(cat.catalystId);
            if (template?.targetSectors) {
              sectorTargetedHits += 1;
              const allowed = new Set(
                template.targetSectors.map((s) => s.toLowerCase()),
              );
              expect(allowed.has(sectorByTicker.get(cat.ticker)!)).toBe(true);
            }
          }
        }
      }

      expect(sectorTargetedHits).toBeGreaterThan(20);
    });
  });

  describe('Price floor, borrow evolution, and staggered ex-dividends', () => {
    it('spikes HTB borrow rates in squeezeMania and mean-reverts afterward while keeping squeezeRisk none calm', () => {
      const career52 = getPackById('career-52')!;
      const initial = createInitialPortfolio(career52);
      let rng = createRng('borrow-evolution');
      let prices = initial.pricesPence;
      let borrows = initial.borrowRatesAprPct;

      const baseBish = borrows['BISH']!;
      const baseSevn = borrows['SEVN']!;

      // 4 weeks of squeezeMania should spike high-risk crowded short BISH
      for (let w = 1; w <= 4; w += 1) {
        const step = generateMarketTick(
          rng,
          career52,
          w,
          'squeezeMania',
          prices,
          borrows,
          [],
        );
        rng = step.nextRng;
        prices = step.tick.pricesPence;
        borrows = step.tick.borrowRatesAprPct;
      }

      const spikedBish = borrows['BISH']!;
      expect(spikedBish).toBeGreaterThan(baseBish + 15);
      // SEVN has squeezeRisk: 'none' -> remains near baseBorrowRatePct
      expect(Math.abs(borrows['SEVN']! - baseSevn)).toBeLessThanOrEqual(1.6);

      // 8 weeks of grindUp should mean-revert BISH borrow rate down toward base
      for (let w = 5; w <= 12; w += 1) {
        const step = generateMarketTick(
          rng,
          career52,
          w,
          'grindUp',
          prices,
          borrows,
          [],
        );
        rng = step.nextRng;
        prices = step.tick.pricesPence;
        borrows = step.tick.borrowRatesAprPct;
      }

      expect(borrows['BISH']!).toBeLessThan(spikedBish - 10);
    });

    it('enforces strict minimum price floor under extreme negative shocks', () => {
      const pack = createFixturePack();
      let rng = createRng('price-floor-stress');
      let prices: Readonly<Record<string, number>> = {
        HYPE: 25,
        COW: 20,
        SQZ: 15,
        DEF: 30,
      };
      const borrows = createInitialPortfolio(pack).borrowRatesAprPct;

      const megaBearCatalyst: PendingCatalyst = {
        instanceId: 'crash-1',
        catalystId: 'cat-sec-probe',
        companyId: 'hype-co',
        ticker: 'HYPE',
        headline: 'Crash',
        previewReport: 'Crash preview',
        whyItMoved: 'Crashed',
        telegraphedWeek: 1,
        fireWeek: 1,
        isSqueeze: false,
        priceShockRangePct: [-95, -90],
        guaranteed: false,
      };

      const step = generateMarketTick(
        rng,
        pack,
        1,
        'riskOff',
        prices,
        borrows,
        [megaBearCatalyst],
      );

      for (const price of Object.values(step.tick.pricesPence)) {
        expect(Number.isInteger(price)).toBe(true);
        expect(Number.isFinite(price)).toBe(true);
        expect(price).toBeGreaterThanOrEqual(MIN_PRICE_PENCE);
      }
    });

    it('computes staggered ex-dividend cadences and exDivNextWeek indicators accurately', () => {
      const desk02 = getPackById('desk02-cost-of-carry')!;
      const career52 = getPackById('career-52')!;

      expect(getDividendCadenceWeeks(desk02)).toBe(4);
      expect(getDividendCadenceWeeks(career52)).toBe(13);

      // In career-52, verify dividend payouts spread across different weeks in Q1
      const exDivWeeksSeen = new Set<number>();
      for (let week = 1; week <= 13; week += 1) {
        const weekPayouts = getDividendsForWeek(career52, week);
        const snapshot = getDividendScheduleSnapshot(career52, week);

        for (const company of career52.companies) {
          const paid = weekPayouts[company.ticker] ?? 0;
          const info = snapshot[company.ticker]!;
          if (paid > 0) {
            exDivWeeksSeen.add(week);
            expect(info.exDivNextWeek).toBe(true);
            expect(info.upcomingDividendPence).toBe(paid);
            expect(paid).toBe(majorToPence(company.weeklyDividend * 13));
          } else {
            expect(info.exDivNextWeek).toBe(false);
            expect(info.upcomingDividendPence).toBe(0);
          }
        }
      }

      // Multiple distinct ex-div weeks in Q1 (staggered rather than all on week 1)
      expect(exDivWeeksSeen.size).toBeGreaterThanOrEqual(4);
    });

    it('aligns pre-Week-1 initial price history with the opening market regime while ending at initial prices', () => {
      const desk01 = getPackById('desk01-going-short')!;
      const initialPrices = createInitialPortfolio(desk01).pricesPence;

      let riskOffTotalReturnPct = 0;
      let grindUpTotalReturnPct = 0;
      const sampleSeeds = 25;

      for (let i = 0; i < sampleSeeds; i += 1) {
        const riskOffHist = generateInitialPriceHistory(
          `regime-hist-${i}`,
          desk01,
          initialPrices,
          'riskOff',
        );
        const grindUpHist = generateInitialPriceHistory(
          `regime-hist-${i}`,
          desk01,
          initialPrices,
          'grindUp',
        );

        for (const company of desk01.companies) {
          const ro = riskOffHist[company.ticker]!;
          const gu = grindUpHist[company.ticker]!;
          expect(ro[ro.length - 1]).toBe(initialPrices[company.ticker]);
          expect(gu[gu.length - 1]).toBe(initialPrices[company.ticker]);

          riskOffTotalReturnPct +=
            ((ro[ro.length - 1]! - ro[ro.length - 2]!) / ro[ro.length - 2]!) *
            100;
          grindUpTotalReturnPct +=
            ((gu[gu.length - 1]! - gu[gu.length - 2]!) / gu[gu.length - 2]!) *
            100;
        }
      }

      const denom = sampleSeeds * desk01.companies.length;
      expect(riskOffTotalReturnPct / denom).toBeLessThan(-1.0);
      expect(grindUpTotalReturnPct / denom).toBeGreaterThan(0.5);
    });
  });
});
