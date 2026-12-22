import { z } from 'zod';

export const COMPANY_ARCHETYPES = [
  'overvalued-hype',
  'cash-cow',
  'cyclical',
  'crowded-short',
  'defensive',
] as const;

export const SQUEEZE_RISKS = ['none', 'low', 'medium', 'high'] as const;

export const MARKET_REGIMES = [
  'grindUp',
  'chop',
  'riskOff',
  'squeezeMania',
] as const;

export type CompanyArchetype = (typeof COMPANY_ARCHETYPES)[number];
export type SqueezeRisk = (typeof SQUEEZE_RISKS)[number];
export type MarketRegime = (typeof MARKET_REGIMES)[number];

export const CompanyArchetypeSchema = z.enum(COMPANY_ARCHETYPES);
export const SqueezeRiskSchema = z.enum(SQUEEZE_RISKS);

export const MechanicsSchema = z.object({
  allowShorting: z.boolean(),
  maxLeverage: z.number().finite().min(1, 'maxLeverage must be at least 1.0'),
  enableBorrowFees: z.boolean(),
  enableDividends: z.boolean(),
  enableSqueezes: z.boolean(),
  enableRedemptions: z.boolean(),
  commissionBps: z.number().finite().min(0).max(10_000).default(10),
  marginInterestAprPct: z.number().finite().min(0).max(500).default(8),
  liquidationSlippagePct: z.number().finite().min(0).lt(100).default(4),
  liquidationTargetBufferPct: z.number().finite().min(0).lt(100).default(5),
});

export const UiUnlocksSchema = z.object({
  showMarginCushion: z.boolean(),
  showBorrowBadges: z.boolean(),
  showRegimeBanner: z.boolean(),
  showCarryBreakdown: z.boolean(),
  showRedemptionTracker: z.boolean(),
});

export const RulesSchema = z.object({
  totalWeeks: z.number().int().positive('totalWeeks must be a positive integer'),
  startingCash: z.number().finite().positive('startingCash must be positive'),
  currencySymbol: z.string().trim().min(1, 'currencySymbol is required'),
  initialMarginPct: z
    .number()
    .finite()
    .gt(0, 'initialMarginPct must be > 0')
    .lte(100, 'initialMarginPct must be <= 100'),
  maintenanceMarginPct: z
    .number()
    .finite()
    .gt(0, 'maintenanceMarginPct must be > 0')
    .lt(100, 'maintenanceMarginPct must be < 100'),
  quarterlyHurdlePct: z.number().finite(),
  redemptionPctOnMiss: z.number().finite().min(0).lte(100),
  shutdownFloorPct: z.number().finite().min(0).lt(100),
});

const REGIME_WEIGHT_SUM_TOLERANCE = 0.001;

export const RegimeWeightsSchema = z
  .object({
    grindUp: z.number().finite().min(0).max(1),
    chop: z.number().finite().min(0).max(1),
    riskOff: z.number().finite().min(0).max(1),
    squeezeMania: z.number().finite().min(0).max(1),
  })
  .superRefine((weights, ctx) => {
    const sum =
      weights.grindUp + weights.chop + weights.riskOff + weights.squeezeMania;
    if (Math.abs(sum - 1) > REGIME_WEIGHT_SUM_TOLERANCE) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `regimeWeights must sum to ~1.0 (got ${sum.toFixed(4)})`,
      });
    }
  });

export const MarketModelSchema = z.object({
  regimeWeights: RegimeWeightsSchema,
  regimeStickiness: z.number().finite().min(0).max(1).optional(),
  minRegimeDurationWeeks: z.number().int().positive().optional(),
});

export const CompanyDefinitionSchema = z.object({
  id: z.string().trim().min(1, 'company id is required'),
  ticker: z.string().trim().min(1, 'company ticker is required'),
  name: z.string().trim().min(1, 'company name is required'),
  sector: z.string().trim().min(1, 'company sector is required'),
  archetype: CompanyArchetypeSchema,
  initialPrice: z.number().finite().positive('initialPrice must be positive'),
  weeklyDividend: z
    .number()
    .finite()
    .min(0, 'weeklyDividend cannot be negative'),
  weeklyVolatilityPct: z
    .number()
    .finite()
    .min(0, 'weeklyVolatilityPct cannot be negative'),
  beta: z.number().finite(),
  baseBorrowRatePct: z
    .number()
    .finite()
    .min(0, 'baseBorrowRatePct cannot be negative'),
  squeezeRisk: SqueezeRiskSchema,
  summary: z.string().trim().min(1, 'company summary is required'),
});

const PercentRangeSchema = z
  .tuple([z.number().finite(), z.number().finite()])
  .superRefine(([min, max], ctx) => {
    if (min > max) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `range minimum (${min}) cannot exceed maximum (${max})`,
      });
    }
  });

export const CatalystTemplateSchema = z.object({
  id: z.string().trim().min(1, 'catalyst id is required'),
  targetArchetype: CompanyArchetypeSchema,
  targetSectors: z
    .array(z.string().trim().min(1, 'target sector cannot be empty'))
    .min(1, 'targetSectors must contain at least one sector when specified')
    .optional(),
  headline: z.string().trim().min(1, 'catalyst headline is required'),
  previewReport: z.string().trim().min(1, 'catalyst previewReport is required'),
  whyItMoved: z.string().trim().min(1, 'catalyst whyItMoved is required'),
  priceShockRangePct: PercentRangeSchema.superRefine(([min], ctx) => {
    if (min <= -100) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `priceShockRangePct minimum (${min}) must be greater than -100`,
      });
    }
  }),
  borrowSpikeRangePct: PercentRangeSchema.superRefine(([min], ctx) => {
    if (min < 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `borrowSpikeRangePct minimum (${min}) cannot be negative`,
      });
    }
  }).optional(),
  isSqueeze: z.boolean().optional(),
  telegraphWeeks: z
    .number()
    .int()
    .min(0, 'telegraphWeeks must be a non-negative integer'),
});

export const GuaranteedCatalystSchema = z.object({
  catalystId: z.string().trim().min(1, 'catalystId is required'),
  windowWeeks: z
    .tuple([z.number().int().positive(), z.number().int().positive()])
    .superRefine(([minWeek, maxWeek], ctx) => {
      if (minWeek > maxWeek) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `windowWeeks minimum (${minWeek}) cannot exceed maximum (${maxWeek})`,
        });
      }
    }),
});

export const ScenarioPackSchema = z
  .object({
    schemaVersion: z.literal(1),
    packId: z.string().trim().min(1, 'packId is required'),
    packVersion: z.string().trim().min(1, 'packVersion is required'),
    tierNumber: z.number().int().positive('tierNumber must be a positive integer'),
    title: z.string().trim().min(1, 'title is required'),
    subtitle: z.string().trim().min(1, 'subtitle is required'),
    description: z.string().trim().min(1, 'description is required'),
    conceptsUnlocked: z.array(z.string().trim().min(1)),
    mechanics: MechanicsSchema,
    uiUnlocks: UiUnlocksSchema,
    rules: RulesSchema,
    marketModel: MarketModelSchema,
    companies: z
      .array(CompanyDefinitionSchema)
      .min(1, 'companies must contain at least one company'),
    catalystPool: z.array(CatalystTemplateSchema),
    guaranteedCatalysts: z.array(GuaranteedCatalystSchema).optional(),
  })
  .superRefine((pack, ctx) => {
    if (pack.rules.maintenanceMarginPct >= pack.rules.initialMarginPct) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['rules', 'maintenanceMarginPct'],
        message: `maintenanceMarginPct (${pack.rules.maintenanceMarginPct}) must be strictly less than initialMarginPct (${pack.rules.initialMarginPct})`,
      });
    }

    const effectiveMinEquityPct = 100 / pack.mechanics.maxLeverage;
    if (
      pack.rules.maintenanceMarginPct >= effectiveMinEquityPct &&
      pack.mechanics.maxLeverage > 1
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['mechanics', 'maxLeverage'],
        message: `maxLeverage (${pack.mechanics.maxLeverage}x, implying ${effectiveMinEquityPct.toFixed(2)}% minimum equity) conflicts with maintenanceMarginPct (${pack.rules.maintenanceMarginPct}%)`,
      });
    }

    if (
      pack.rules.maintenanceMarginPct +
        pack.mechanics.liquidationTargetBufferPct >=
      100
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['mechanics', 'liquidationTargetBufferPct'],
        message: `maintenanceMarginPct + liquidationTargetBufferPct must be < 100`,
      });
    }

    const seenCompanyIds = new Set<string>();
    const seenTickers = new Set<string>();
    pack.companies.forEach((company, idx) => {
      if (seenCompanyIds.has(company.id)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['companies', idx, 'id'],
          message: `Duplicate company id "${company.id}"`,
        });
      }
      seenCompanyIds.add(company.id);

      const normalizedTicker = company.ticker.toUpperCase();
      if (seenTickers.has(normalizedTicker)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['companies', idx, 'ticker'],
          message: `Duplicate company ticker "${company.ticker}"`,
        });
      }
      seenTickers.add(normalizedTicker);
    });

    const catalystIds = new Set<string>();
    pack.catalystPool.forEach((catalyst, idx) => {
      if (catalystIds.has(catalyst.id)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['catalystPool', idx, 'id'],
          message: `Duplicate catalyst id "${catalyst.id}"`,
        });
      }
      catalystIds.add(catalyst.id);
    });

    pack.guaranteedCatalysts?.forEach((gc, idx) => {
      if (!catalystIds.has(gc.catalystId)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['guaranteedCatalysts', idx, 'catalystId'],
          message: `guaranteedCatalyst references unknown catalystId "${gc.catalystId}"`,
        });
      }
      if (gc.windowWeeks[1] > pack.rules.totalWeeks) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['guaranteedCatalysts', idx, 'windowWeeks'],
          message: `windowWeeks upper bound (${gc.windowWeeks[1]}) exceeds totalWeeks (${pack.rules.totalWeeks})`,
        });
      }
    });
  });

export type ScenarioPack = z.infer<typeof ScenarioPackSchema>;
export type ScenarioPackInput = z.input<typeof ScenarioPackSchema>;
export type Mechanics = z.infer<typeof MechanicsSchema>;
export type UiUnlocks = z.infer<typeof UiUnlocksSchema>;
export type Rules = z.infer<typeof RulesSchema>;
export type MarketModel = z.infer<typeof MarketModelSchema>;
export type CompanyDefinition = z.infer<typeof CompanyDefinitionSchema>;
export type CatalystTemplate = z.infer<typeof CatalystTemplateSchema>;
export type GuaranteedCatalyst = z.infer<typeof GuaranteedCatalystSchema>;

export interface ScenarioPackValidationError {
  readonly path: string;
  readonly message: string;
  readonly code: string;
}

export type ParseScenarioPackResult =
  | { readonly ok: true; readonly data: ScenarioPack }
  | { readonly ok: false; readonly errors: readonly ScenarioPackValidationError[] };

export function parseScenarioPack(raw: unknown): ParseScenarioPackResult {
  const result = ScenarioPackSchema.safeParse(raw);
  if (result.success) {
    return { ok: true, data: result.data };
  }
  return {
    ok: false,
    errors: result.error.issues.map((issue) => ({
      path: issue.path.length > 0 ? issue.path.join('.') : '<root>',
      message: issue.message,
      code: issue.code,
    })),
  };
}
